// Report test fixture: a horizontal drum shell with a loose instrument weight, and a second equipment, evaluated by
// the kernel. TEST INPUTS only (families and specs are not shipped data); expected numbers are worked by hand in
// the tests.
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_ALLOWANCE_MATRIX,
  DEFAULT_RULE_MATRIX,
  equipmentReport,
  evaluateProject,
  projectReport,
  type Equipment,
  type EvaluationEnvironment,
  type ProjectDoc,
} from '@oet/tonnage-core';

const uid = (n: number): string => `0190a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const SUB = uid(0xa1);

export const ENV: EvaluationEnvironment = {
  materials: {
    families: [{ id: 'cs', name: 'Carbon steel', density: 7850, aliases: [] }],
    builtin: [
      { id: 'sa-516-70', name: 'SA-516 Gr.70', familyId: 'cs', form: 'plate', aliases: [], scope: 'builtin' },
      { id: 'sa-105', name: 'SA-105', familyId: 'cs', form: 'forging', aliases: [], scope: 'builtin' },
    ],
    datasetVersion: '0.0.0-test',
  },
};

function drum(id: number, tag: string, patch: Partial<Equipment> = {}): Equipment {
  return {
    id: uid(id),
    tag,
    service: 'Flash drum, "HP"',
    qty: 1,
    type: 'vessel-horizontal',
    subCategoryId: SUB,
    maturity: 'preliminary',
    workingRev: 'A',
    body: {
      kind: 'vessel',
      orientation: 'horizontal',
      // 2000 ID × 12 × 6000 shell, no heads
      elements: [
        { id: uid(id + 1), type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 6000 },
      ],
    },
    nozzles: [],
    supports: [],
    internals: [],
    piping: [],
    platforms: [],
    insulation: [],
    lining: [],
    attachments: [{ id: uid(id + 2), loose: { description: 'Instruments', kg: 50, bucket: 'operating' } }],
    liquids: [],
    hydrotest: { shopFill: 'full', siteFill: 'full' },
    ...patch,
  };
}

export function fixtureProject(): ProjectDoc {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: uid(1),
    name: 'Report fixture',
    jobNo: 'J-100',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    unitSystem: 'metric',
    subCategories: [{ id: SUB, name: 'Drums', order: 0 }],
    settings: {
      ruleMatrix: structuredClone(DEFAULT_RULE_MATRIX),
      allowanceMatrix: structuredClone(DEFAULT_ALLOWANCE_MATRIX),
      projectionTable: [{ maxNps: 60, projectionMm: 200 }],
      padRule: { odFactor: 2, thicknessMode: 'shell' },
      cutoutDeduction: true,
      plateSeriesMm: [6, 8, 10, 12, 14, 16],
      scrapPct: { plate: 0.1, forging: 0, pipe: 0, tube: 0, fitting: 0, bolting: 0, section: 0, casting: 0 },
      weldMetalPct: 0,
      lapAllowancePct: { bottom: 0, roof: 0 },
      testWaterDensity: 1000,
      formDefaults: {
        plate: 'sa-516-70',
        forging: 'sa-105',
        pipe: 'sa-105',
        tube: 'sa-105',
        fitting: 'sa-105',
        bolting: 'sa-105',
        section: 'sa-105',
        casting: 'sa-105',
      },
      rounding: {},
    },
    equipment: [
      drum(0x10, 'V-101'),
      drum(0x20, 'V-102', { qty: 2, maturity: 'detailed', service: undefined }),
    ],
    scoped: { parts: [], datasetOverrides: [], specs: [], packs: [] },
    snapshots: [],
    docNumberPattern: '{PROJ}-{TAG}-WT-{REV}',
  } as ProjectDoc;
}

export const OPTS = {
  appVersion: '0.0.1',
  generatedAt: '2026-12-01T10:00:00Z',
  preparedBy: { name: 'A. Engineer' },
};

export function fixtureReports() {
  const project = fixtureProject();
  const result = evaluateProject(project, ENV);
  const equipment = project.equipment.map((e, i) =>
    equipmentReport(project, { equipment: e, evaluation: result.equipment[i]! }, OPTS),
  );
  return { project, result, equipment, project_: projectReport(project, result, OPTS) };
}

/**
 * A tank report: ID 10 000, courses 2000 t10 / 2000 t8 / 1500 t6 (H = 5500), plate length 8000, annular ring
 * 600 × 10, self-supported cone 1:16, two wind girders, a ladder; liquid at 3000 mm, full site hydrotest.
 */
export function fixtureTankReport() {
  const project = fixtureProject();
  const tank: Equipment = {
    ...drum(0x30, 'T-301'),
    type: 'tank',
    service: 'Diesel storage',
    body: {
      kind: 'tank',
      diameter: 10000,
      courses: [
        { height: 2000, thickness: 10 },
        { height: 2000, thickness: 8 },
        { height: 1500, thickness: 6 },
      ],
      plateLength: 8000,
      bottom: { type: 'flat', sketchThickness: 8, annularWidth: 600, annularThickness: 10 },
      roof: { type: 'cone-self', thickness: 6, slope: 0.0625 },
      windGirders: [{ elevation: 3000 }, { elevation: 5500 }],
      stairs: { type: 'ladder', kgPerM: 20, height: 5500 },
    },
    attachments: [],
    liquids: [{ levelMm: 3000, density: 850 }],
    hydrotest: { shopFill: 'none', siteFill: 'full' },
  };
  project.equipment = [tank];
  const result = evaluateProject(project, ENV);
  const report = equipmentReport(project, { equipment: tank, evaluation: result.equipment[0]! }, OPTS);
  return { project, result, report };
}
