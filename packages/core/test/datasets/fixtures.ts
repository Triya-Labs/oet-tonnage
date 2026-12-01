// Synthetic dataset files for the datasets/ tests. The numbers are round values chosen for easy hand
// arithmetic, NOT catalogue data: real rows come only from oet-datasets (docs/DATASETS.md).

/** A `pipe` group file in the oet-datasets column layout (pipe.b36 1.0.0). */
export const PIPE = {
  name: 'pipe.b36',
  version: '1.0.0',
  kind: 'computed',
  source: 'synthetic test fixture',
  unitsIn: 'in',
  units: { length: 'mm' },
  columns: ['nps', 'schedule', 'standard', 'odMm', 'wallMm', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [
    ['6', '40', 'B36.10M', 100, 10, 'synthetic', 'script:test', '2026-12-01'],
    ['1-1/4', '80', 'B36.10M', 40, 5, 'synthetic', 'script:test', '2026-12-01'],
    ['1/2', 'STD', 'B36.10M', 20, 2, 'synthetic', 'script:test', '2026-12-01'],
    ['1/2', '10S', 'B36.19M', 20, 1, 'synthetic', 'script:test', '2026-12-01'],
  ],
};

/** A `tube` group file in the oet-datasets column layout (tube.tema 1.0.0). OD mm = inch label × 25.4. */
export const TUBE = {
  name: 'tube.tema',
  version: '1.0.0',
  kind: 'computed',
  source: 'synthetic test fixture',
  units: { length: 'mm' },
  columns: ['odIn', 'bwg', 'odMm', 'wallMm', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [
    ['3/4', 16, 19.05, 1.5, 'synthetic', 'script:test', '2026-12-01'],
    ['1', 14, 25.4, 2, 'synthetic', 'script:test', '2026-12-01'],
    ['5/8', 18, 15.875, 1, 'synthetic', 'script:test', '2026-12-01'],
  ],
};

/** A transcribed flange catalogue; the `8|150|WN` row has no `verifiedBy`. */
export const FLANGE = {
  name: 'flange.testcat',
  version: '2.1.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  unitsIn: 'lb',
  units: { mass: 'kg', length: 'mm' },
  columns: ['nps', 'cls', 'type', 'massKg', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [
    ['6', 150, 'WN', 10, 'synthetic', 'tester', '2026-12-01'],
    ['6', 300, 'WN', 20, 'synthetic', 'tester', '2026-12-01'],
    ['6', 150, 'BL', 12, 'synthetic', 'tester', '2026-12-01'],
    ['8', 150, 'WN', 15, 'synthetic', '', ''],
  ],
};

export const SECTION_AA = {
  name: 'section.aa',
  version: '1.0.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['designation', 'kgPerM', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [['AA 100', 10, 'synthetic', 'tester', '2026-12-01']],
};

/** Also lists `AA 100`, with a different mass, to test the catalogue search order. */
export const SECTION_BB = {
  name: 'section.bb',
  version: '1.0.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['designation', 'kgPerM', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [
    ['BB 200', 20, 'synthetic', 'tester', '2026-12-01'],
    ['AA 100', 99, 'synthetic', 'tester', '2026-12-01'],
  ],
};

export const PRESET_TRAYS = {
  name: 'preset.trays',
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['key', 'kgPerM2', 'note'],
  rows: [
    ['sieve', 30, 'approximate'],
    ['valve', 35, 'approximate'],
  ],
};

export const FITTING = {
  name: 'fitting.b169',
  version: '1.0.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['kind', 'nps', 'schedule', 'massKg', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [['elbow90', '6', '40', 25, 'synthetic', 'tester', '2026-12-01']],
};

/** Dimension columns of oet-datasets bolting.b165 (ADR-0023); round synthetic values, not B16.5 data. */
export const BOLTING = {
  name: 'bolting.b165',
  version: '1.0.0',
  kind: 'computed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['nps', 'cls', 'count', 'boltDia', 'boltDiaMm', 'studLenMm', 'nutAfMm', 'nutHMm'],
  rows: [['6', 150, 8, '3/4', 20, 100, 30, 20]],
};

/** A catalogue that gives stud and nut weights instead of dimensions (a pack or company table, ADR-0023). */
export const BOLTING_KG = {
  name: 'bolting.b165',
  version: '0.9.0',
  kind: 'computed',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns: ['nps', 'cls', 'count', 'studKg', 'nutKg'],
  rows: [['6', 150, 8, 0.5, 0.25]],
};

/** Ids are matched exactly (no case folding); extra columns pass through for `materials/`. */
export const MATERIALS = {
  name: 'materials',
  version: '1.0.0',
  kind: 'transcribed',
  source: 'synthetic test fixture',
  units: { density: 'kg/m3' },
  columns: ['id', 'familyId', 'density', 'srcValue', 'verifiedBy', 'verifiedOn'],
  rows: [
    ['cs-plate', 'cs', 7000, 'synthetic', 'tester', '2026-12-01'],
    ['ss-plate', 'ss', 8000, 'synthetic', 'tester', '2026-12-01'],
  ],
};

export const ALL = [PIPE, TUBE, FLANGE, SECTION_AA, SECTION_BB, PRESET_TRAYS, FITTING, BOLTING, MATERIALS];

/** A deep copy, so a test can break one file without touching the shared fixtures. */
export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
