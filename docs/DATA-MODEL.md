# Tonnage — Data model

Status: v0.1. All types live in `packages/core/src/model/` as zod schemas with inferred TypeScript types. This document is the human-readable contract; the zod schemas are the executable one. Changes to persisted shapes require a migration (see §8) and an ADR.

Conventions: ids are UUID v7 strings; all lengths mm, areas m², volumes m³, masses kg, densities kg/m³; `schemaVersion` is an integer; optional fields are omitted, never `null`.

## 1. Project

```ts
interface ProjectDoc {
  schemaVersion: number;              // current: 1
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
```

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
  settingsOverride?: Partial<ProjectSettings>;   // equipment-level overrides
  formDefaultsOverride?: Partial<Record<MaterialForm, string>>;
  allowanceOverride?: Partial<AllowanceMatrix>;
  body: VesselBody | ExchangerBody | TankBody | CustomBody; // per type; see §3
  nozzles: NozzleRow[];
  supports: SupportItem[];
  internals: InternalItem[];
  piping: PipingItem[];
  platforms: PlatformItem[];
  insulation: InsulationLayer[];
  lining: LiningLayer[];
  attachments: AttachmentItem[];       // library/custom parts instances + loose weights
  liquids: LiquidSpec[];               // operating liquids (per element or whole; sides for exchangers)
  hydrotest: { shopFill: 'full' | 'none'; siteFill: 'full' | 'level'; levelMm?: number; densityOverride?: number; waterWeightOverride?: number };
}
```

### 3. Bodies

```ts
interface VesselBody {
  orientation: 'vertical' | 'horizontal';
  elements: Element[];                 // ordered bottom→top or left→right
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

interface ExchangerBody extends VesselBody {
  tema: { front: string; shell: string; rear: string };
  tubes: { od: number; wall: number; wallBasis: 'mm' | 'BWG'; length: number; count?: number; countEstimated?: number;
           pitch: number; layoutDeg: 30 | 45 | 60 | 90; passes: number; uTube: boolean; materialSpecId?: string };
  tubesheets: { thickness: number; od?: number; type: 'fixed' | 'stationary' | 'floating'; materialSpecId?: string; cladding?: LiningLayer }[];
  baffles: { type: 'single' | 'double' | 'ntiw' | 'support'; cutPct?: number; count?: number; spacing?: number; thickness: number; materialSpecId?: string };
  tieRods?: { count: number; diameter: number; length: number };
  partitionPlates?: { count: number; height: number; length: number; thickness: number };
  impingement?: { width: number; length: number; thickness: number };
  longitudinalBaffle?: { length: number; height: number; thickness: number };
  floatingHead?: PartInstance; backingRing?: PartInstance; expansionJoint?: PartInstance;
}

interface TankBody {
  diameter: number;                                     // mm (ID)
  courses: { height: number; thickness: number; materialSpecId?: string }[];
  plateLength: number;                                  // standard plate length mm (6000/8000/10000)
  bottom: { type: 'flat' | 'double'; annularWidth?: number; annularThickness?: number; sketchThickness: number;
            stiffeners?: SectionGrid; lapPct?: number };
  roof: { type: 'cone-self' | 'cone-supported' | 'dome' | 'flat';
          thickness: number; slope?: number; domeRadius?: number; lapPct?: number;
          rafters?: SectionArray; girders?: SectionArray; columns?: SectionArray; stiffeners?: SectionGrid };
  curbAngle?: { sectionId: string };
  windGirders: { elevation: number; sectionId?: string; builtUp?: Primitive[] }[];
  stairs?: { type: 'spiral' | 'ladder'; kgPerM: number; height: number; handrailKgPerM?: number; cageKgPerM?: number };
}

interface CustomBody { lump: Partial<Record<Bucket, number>>; description?: string }
```

### 4. Rows and items

```ts
interface NozzleRow {
  id: string; mark: string; qty: number; nps: number; cls: number;
  flangeType: 'WN' | 'SO' | 'LWN' | 'LJ' | 'none'; schedule: string;
  projection?: number; insideProjection?: number;       // mm; default from table
  blind: boolean; pad?: { od?: number; thickness?: number } | false; davit: boolean;
  elementId?: string; elevation?: number; orientationDeg?: number;
  materialOverride?: { neck?: string; flange?: string; bolting?: string; pad?: string };
  categoryOverride?: Category; bucketOverride?: Partial<BucketFlags>;
}

interface SupportItem   { id: string; part: PartInstance }            // skirt/saddle/legs/lugs/ring girder from built-in parametric parts
interface InternalItem  { id: string; kind: 'trays' | 'packing' | 'demister' | 'part'; /* kind-specific fields */ ... ; shopFitted?: boolean; installedDuringTest?: boolean }
interface PipingItem    { id: string; kind: 'coil' | 'limpet' | 'run'; /* coil geometry or pipe run with fittings counts */ ...; location: 'internal' | 'external'; shopFitted: boolean }
interface PlatformItem  { id: string; elevation: number; spanDeg: number; width: number; presetId: string; handrailKgPerM?: number; ladder?: {...}; clips?: PartInstance }
interface InsulationLayer { id: string; elementIds: string[]; kind: 'hot' | 'cold'; thickness: number; density: number; claddingKgPerM2: number; extraPct: number }
interface LiningLayer     { id: string; elementIds: string[]; thickness?: number; density?: number; kgPerM2?: number; materialSpecId?: string }
interface AttachmentItem  { id: string; part?: PartInstance; loose?: { description: string; kg: number; bucket: 'operating' | 'empty' } }
interface LiquidSpec      { side?: 'shell' | 'tube'; levelMm?: number; levelPct?: number; density: number; elementId?: string }
```

### 5. Line items and primitives (evaluation output and custom parts)

```ts
type Category =
  | 'pressure' | 'nozzle' | 'bolting' | 'support' | 'welded-internal' | 'welded-external'
  | 'coil' | 'piping' | 'lining' | 'tray' | 'packing' | 'platform' | 'insulation'
  | 'fireproofing' | 'loose' | 'liquid' | 'test-water' | 'anchor-bolt';

type Bucket = 'fabrication' | 'empty' | 'operating' | 'shopHydro' | 'siteHydro';
type BucketFlags = Record<Bucket, boolean>;
type RuleMatrix = Record<Category, BucketFlags>;

type PrimitiveKind =
  | 'plate-rect' | 'plate-circle' | 'plate-polygon' | 'annulus' | 'cylinder' | 'cone'
  | 'sphere-zone' | 'torus' | 'revolve' | 'extrude' | 'pipe' | 'tube' | 'section'
  | 'fixed' | 'area' | 'volume';

interface Primitive {
  id: string; kind: PrimitiveKind;
  params: Record<string, number | string>;  // string = expression (custom parts only; resolved before evaluation)
  qty: number;                              // may be negative (hole)
  materialSpecId?: string; form?: MaterialForm;
  note?: string; imageAssetId?: string;
}

interface LineItem {                        // produced by builders and part expansion
  id: string; source: 'elements' | 'nozzles' | 'supports' | 'internals' | 'piping' | 'platforms' | 'insulation' | 'lining' | 'attachments' | 'liquid' | 'custom';
  sourceId: string;                         // the row/item that produced it (stable)
  label: string; category: Category; primitives: Primitive[];
  flags: { shopFitted?: boolean; installedDuringTest?: boolean };
  bucketOverride?: Partial<BucketFlags>;
}

interface EvaluatedLine extends LineItem {
  finishedKg: number; orderedKg?: number; areaM2?: number; volumeM3?: number;
  basis: string;                            // "Ø3000 ID × 12 × 4500 L, SA-516-70, 7850 → 4,006 kg"
  provenance: { datasetVersion?: string; rowId?: string; layer?: string; source?: string }[];
  buckets: BucketFlags;
  allowancePct: number;
}
```

### 6. Parts, library, packs

```ts
interface Part {
  id: string; name: string; version: string;         // semver
  scope: 'builtin' | 'library' | 'project';
  inputs: { name: string; unit: 'mm' | 'kg' | 'count' | 'deg' | 'none'; default: number; binding?: Binding }[];
  tables?: LookupTable[];                            // keyed on an input; nearest-lower or exact
  primitives: Primitive[];                           // params may be expressions over inputs
  category: Category; tags: string[]; note?: string; imageAssetId?: string;
}
type Binding = 'shell.ID' | 'shell.OD' | 'shell.t' | 'element.ID' | 'element.OD' | 'element.t' | 'nozzle.NPS' | 'equipment.emptyKg' | 'equipment.operatingKg';
interface LookupTable { name: string; keyInput: string; mode: 'exact' | 'step'; rows: { key: number; values: Record<string, number> }[] }
interface PartInstance { partId: string; partVersion: string; inputValues?: Record<string, number>; qty: number; elementId?: string; elevation?: number }
interface Pack { id: string; name: string; version: string; parts: Part[]; tables: LookupTable[]; projectionTable?: ...; padRule?: ...; attribution: string }
```

### 7. Snapshots

```ts
interface Snapshot {
  id: string; equipmentId: string; rev: string; reason?: string;
  issuedAt: string; preparedBy: EngineerProfile;
  appVersion: string; schemaVersion: number; datasetVersions: Record<string, string>;
  inputs: Equipment;                              // deep copy at issue time
  resolved: { settings: ProjectSettings; parts: Part[]; datasetRows: Record<string, unknown> };
  result: EquipmentResult;                        // full evaluation output
  contentHash: string;                            // sha-256 of canonical JSON of {inputs, resolved, result}
}
```

### 8. Versioning and migrations

- `schemaVersion` on `ProjectDoc`, `Snapshot`, library records, settings, and the package manifest.
- `core/model/migrations/index.ts` exports `migrate(doc): doc` applying `v1→v2`, `v2→v3`… in order; each migration is a pure function with a test and an archived input fixture under `reference-cases/fixtures/schema/vN/`.
- Never change the meaning of an existing field; add a new one and migrate. Never remove a migration.
- Package manifest:

```json
{ "format": "tonnage-package", "formatVersion": 1, "schemaVersion": 1, "appVersion": "0.3.0",
  "kind": "project" | "equipment", "exportedAt": "...", "sender": { "name": "...", "company": "..." },
  "datasetVersions": { "pipe": "1.0.0", "flange.texasflange": "1.0.0" },
  "contents": ["project.json", "parts/…", "datasets/…", "assets/…", "reports/…"],
  "stripped": { "cost": true }, "contentHash": "sha256-…" }
```

### 9. Units

Storage is SI. `core/units` provides `display(value, quantity, unitSystem)` and `parse(text, quantity, unitSystem)`; the UI binds inputs through these. NPS and class are nominal labels and never converted. Rounding table (per quantity) lives in settings and is applied only at display/report time.
