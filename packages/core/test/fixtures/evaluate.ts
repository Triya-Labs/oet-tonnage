// Project and equipment fixtures for evaluate/ tests (docs/KERNEL.md §16, ARCHITECTURE §3).
//
// TEST INPUTS only: settings are the shipped defaults (PRD §6 rule matrix, KERNEL §9 allowance matrix) and the
// material catalogue is the materials/ test fixture. Every expected weight derived from them is worked by hand
// in the test that uses it.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_ALLOWANCE_MATRIX,
  DEFAULT_RULE_MATRIX,
  type Equipment,
  type ProjectDoc,
  type ProjectSettings,
} from '../../src/index';
import { PROJECT_DEFAULTS } from './materials';

export const PROJECT_ID = '0190a1b2-0000-7000-8000-000000000001';
export const SUBCAT_A = '0190a1b2-0000-7000-8000-0000000000a1';
export const SUBCAT_B = '0190a1b2-0000-7000-8000-0000000000b1';

/** A fresh UUID-shaped id per suffix (hex digits only), e.g. `uid('e1')`. */
export function uid(suffix: string): string {
  const hex = suffix
    .replace(/[^0-9a-f]/g, '')
    .padStart(12, '0')
    .slice(-12);
  return `0190a1b2-0000-7000-8000-${hex}`;
}

export function settings(): ProjectSettings {
  return {
    ruleMatrix: structuredClone(DEFAULT_RULE_MATRIX) as ProjectSettings['ruleMatrix'],
    allowanceMatrix: structuredClone(DEFAULT_ALLOWANCE_MATRIX) as ProjectSettings['allowanceMatrix'],
    projectionTable: [
      { maxNps: 12, projectionMm: 200 },
      { maxNps: 60, projectionMm: 250 },
    ],
    padRule: { odFactor: 2, thicknessMode: 'shell' },
    cutoutDeduction: true,
    plateSeriesMm: [6, 8, 10, 12, 14, 16],
    scrapPct: {
      plate: 0,
      forging: 0,
      pipe: 0,
      tube: 0,
      fitting: 0,
      bolting: 0,
      section: 0,
      casting: 0,
    },
    weldMetalPct: 0,
    lapAllowancePct: { bottom: 0, roof: 0 },
    testWaterDensity: 1000,
    formDefaults: { ...PROJECT_DEFAULTS },
    rounding: {},
  };
}

/** An equipment with every list empty; `patch` fills what a test needs. */
export function equipment(patch: Partial<Equipment> & Pick<Equipment, 'id'>): Equipment {
  return {
    tag: 'V-101',
    qty: 1,
    type: 'custom',
    subCategoryId: SUBCAT_A,
    maturity: 'preliminary',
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
    ...patch,
  };
}

/** A horizontal drum body: one shell 2000 ID × 12 × 6000 (the elements builder is not part of M1.10). */
export function drumBody(): Equipment['body'] {
  return {
    kind: 'vessel',
    orientation: 'horizontal',
    elements: [
      {
        id: uid('e1'),
        type: 'shell',
        diameterBasis: 'ID',
        diameter: 2000,
        thickness: 12,
        length: 6000,
      },
    ],
  };
}

export function project(equipmentList: Equipment[], patch: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: PROJECT_ID,
    name: 'Evaluate fixture',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    unitSystem: 'metric',
    subCategories: [
      { id: SUBCAT_A, name: 'Drums', order: 0 },
      { id: SUBCAT_B, name: 'Packages', order: 1 },
    ],
    settings: settings(),
    equipment: equipmentList,
    scoped: { parts: [], datasetOverrides: [], specs: [], packs: [] },
    snapshots: [],
    docNumberPattern: '{PROJ}-{TAG}-WT-{REV}',
    ...patch,
  };
}
