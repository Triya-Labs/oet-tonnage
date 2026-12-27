// New-project and new-equipment documents (PRD §21–22, ADR-0028). Defaults that the PRD or KERNEL states
// are cited; the rest are product choices recorded in ADR-0028 and open for review (issue "Review: new
// project defaults"). The UI never computes weights; these are inputs only.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_ALLOWANCE_MATRIX,
  DEFAULT_RULE_MATRIX,
  cloneJson,
  type Equipment,
  type ProjectDoc,
  type ProjectSettings,
} from '@oet/tonnage-core';
import type { StartingValues } from '../library/model';

/** Tree groups of a new project (docs/UI-DESIGN.md §2). */
export const DEFAULT_SUB_CATEGORIES = ['Columns', 'Vessels', 'Exchangers', 'Tanks'] as const;

/**
 * Ordered plate thicknesses, mm, for head ordered thickness (KERNEL §2). A common mill series; product
 * choice (ADR-0028), editable in project settings.
 */
export const DEFAULT_PLATE_SERIES_MM = [
  5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 30, 32, 35, 38, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100,
] as const;

/** Carbon-steel spec per product form; ids of `spec` rows in the vendored `materials` dataset. */
export const DEFAULT_FORM_DEFAULTS: ProjectSettings['formDefaults'] = {
  plate: 'sa-516-70',
  forging: 'sa-105',
  pipe: 'sa-106-b',
  tube: 'sa-179',
  fitting: 'sa-234-wpb',
  bolting: 'sa-193-b7',
  section: 'is-2062',
  casting: 'sa-216-wcb',
};

export const DEFAULT_DOC_NUMBER_PATTERN = '{PROJ}-{TAG}-WT-{REV}';

export function defaultSettings(): ProjectSettings {
  return {
    ruleMatrix: cloneJson(DEFAULT_RULE_MATRIX) as ProjectSettings['ruleMatrix'],
    allowanceMatrix: cloneJson(DEFAULT_ALLOWANCE_MATRIX) as ProjectSettings['allowanceMatrix'],
    // PRD §8.4: ≤12″ → 200 mm, >12″ → 250 mm (the last row is open-ended).
    projectionTable: [
      { maxNps: 12, projectionMm: 200 },
      { maxNps: 60, projectionMm: 250 },
    ],
    // KERNEL §3: pad OD = 2.0 × neck OD, pad t = shell t.
    padRule: { odFactor: 2, thicknessMode: 'shell' },
    // PRD §8.4: shell cut-out deduction, default on.
    cutoutDeduction: true,
    plateSeriesMm: [...DEFAULT_PLATE_SERIES_MM],
    // PRD §6: scrap is a project choice; none until the user books it.
    scrapPct: { plate: 0, forging: 0, pipe: 0, tube: 0, fitting: 0, bolting: 0, section: 0, casting: 0 },
    // PRD §6: weld metal ignored by default.
    weldMetalPct: 0,
    // PRD §10: tank bottom and roof lap-weld allowance, default 5 %.
    lapAllowancePct: { bottom: 0.05, roof: 0.05 },
    // PRD §6: test water at 1000 kg/m³.
    testWaterDensity: 1000,
    formDefaults: { ...DEFAULT_FORM_DEFAULTS },
    rounding: {},
  };
}

export interface CreateProjectOptions {
  newId: () => string;
  /** ISO date-time. */
  now: string;
  name: string;
  /** Default 'metric'. */
  unitSystem?: ProjectDoc['unitSystem'];
  /** Rules the user set for new projects in the data book (ADR-0127). */
  starting?: StartingValues;
}

export function createProject({
  newId,
  now,
  name,
  unitSystem = 'metric',
  starting,
}: CreateProjectOptions): ProjectDoc {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
    unitSystem,
    subCategories: DEFAULT_SUB_CATEGORIES.map((n, order) => ({ id: newId(), name: n, order })),
    settings: { ...defaultSettings(), ...(starting && cloneJson(starting)) },
    equipment: [],
    scoped: { parts: [], datasetOverrides: [], specs: [], packs: [] },
    snapshots: [],
    docNumberPattern: DEFAULT_DOC_NUMBER_PATTERN,
  };
}

export interface CreateEquipmentOptions {
  newId: () => string;
  subCategoryId: string;
  tag: string;
}

/**
 * A blank equipment: custom body with no lumps, every list empty, maturity Datasheet (the least mature, so
 * the largest allowance applies until the user says otherwise). The quick-start dialog (M3.3) replaces it.
 */
export function createEquipment({ newId, subCategoryId, tag }: CreateEquipmentOptions): Equipment {
  return {
    id: newId(),
    tag,
    qty: 1,
    type: 'custom',
    subCategoryId,
    maturity: 'datasheet',
    workingRev: 'A',
    body: { kind: 'custom', lump: {} },
    nozzles: [],
    supports: [],
    internals: [],
    piping: [],
    platforms: [],
    insulation: [],
    lining: [],
    attachments: [],
    liquids: [],
    hydrotest: { shopFill: 'full', siteFill: 'full' },
  };
}

/** `EQ-<n>` one past the highest `EQ-<n>` tag already used. */
export function nextTag(tags: readonly string[]): string {
  let max = 0;
  for (const tag of tags) {
    const m = /^EQ-(\d+)$/.exec(tag);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `EQ-${max + 1}`;
}
