// Fixtures for snapshots/ and package/ tests (docs/KERNEL.md §17–18). TEST INPUTS only (made-up parts, specs,
// overrides); every expected weight derived from them is worked by hand in the test that uses it.
import {
  buildDatasetIndex,
  type DatasetOverride,
  type EngineerProfile,
  type Equipment,
  type EvaluationEnvironment,
  type MaterialSpec,
  type Part,
  type ProjectDoc,
} from '../../src/index';
import { PIPE } from '../datasets/fixtures';
import { equipment, project, uid, SUBCAT_A, SUBCAT_B } from './evaluate';
import { BUILTIN_SPECS, FAMILIES } from './materials';
import { PACK } from './parts';

/** A user-library spec: carbon steel plate, family density 7850 kg/m³. */
export const LIB_SPEC: MaterialSpec = {
  id: 'lib-cs-plate',
  name: 'Lib CS plate',
  familyId: 'cs',
  form: 'plate',
  aliases: [],
  scope: 'library',
};

/**
 * A user-library part: one 1000 × 1000 × 10 plate in `lib-cs-plate`, category support.
 * A = 1 m², V = 0.01 m³, m = 0.01 × 7850 = 78.5 kg.
 */
export const LIB_PLATE: Part = {
  id: 'lib-plate',
  name: 'Library plate',
  version: '1.0.0',
  scope: 'library',
  inputs: [],
  primitives: [
    {
      id: 'p',
      kind: 'plate-rect',
      params: { w: 1000, h: 1000, t: 10 },
      qty: 1,
      materialSpecId: 'lib-cs-plate',
    },
  ],
  category: 'support',
  tags: [],
  imageAssetId: 'img-1',
};

/** A built-in part: NPS 6 SCH 40 pipe × 1000 L from the `pipe.b36` fixture (OD 100, wall 10 before overrides). */
export const SPOOL: Part = {
  id: 'test-spool',
  name: 'Test spool',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [],
  primitives: [{ id: 'pipe', kind: 'pipe', params: { nps: '6', schedule: '40', L: 1000 }, qty: 1 }],
  category: 'piping',
  tags: [],
};

/** Pack layer: row 6|40 OD → 110. */
export const PACK_OVERRIDE: DatasetOverride = {
  id: uid('0f1'),
  dataset: 'pipe.b36',
  key: '6|40',
  values: { odMm: 110 },
};
/** Library layer: row 6|40 wall → 5. With the pack layer the row is OD 110 × wall 5. */
export const LIB_OVERRIDE: DatasetOverride = {
  id: uid('0f2'),
  dataset: 'pipe.b36',
  key: '6|40',
  values: { wallMm: 5 },
};
/** A library override of a row nothing uses: never packaged. */
export const UNUSED_OVERRIDE: DatasetOverride = {
  id: uid('0f3'),
  dataset: 'pipe.b36',
  key: '1/2|STD',
  values: { wallMm: 3 },
};

/** The sender's machine: built-ins, a user library, an installed pack, layered overrides. */
export const SENDER_ENV: EvaluationEnvironment = {
  materials: {
    families: FAMILIES,
    builtin: BUILTIN_SPECS,
    library: [LIB_SPEC],
    datasetVersion: '0.0.0-test',
  },
  parts: { builtin: [SPOOL], library: [LIB_PLATE] },
  packs: [PACK],
  datasets: buildDatasetIndex([PIPE]).index,
  datasetOverrides: { pack: [PACK_OVERRIDE], library: [LIB_OVERRIDE, UNUSED_OVERRIDE] },
};

/** The recipient's machine: the same built-ins and datasets, no user library, no packs installed. */
export const RECIPIENT_ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  parts: { builtin: [SPOOL] },
  datasets: buildDatasetIndex([PIPE]).index,
};

export const E1 = uid('e1');
export const E2 = uid('e2');
export const SUP1 = uid('5a1');
export const ATT1 = uid('a01');
export const ATT2 = uid('a02');

export const PROFILE: EngineerProfile = { name: 'A. Engineer', company: 'EPC Ltd' };

/**
 * E1 (V-101, sub-category A, preliminary): support = library plate (78.5 kg, category support) and an
 * attachment = built-in spool (pipe row 6|40 after overrides, category piping).
 */
export function e1(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: E1,
    tag: 'V-101',
    supports: [{ id: SUP1, part: { partId: 'lib-plate', partVersion: '1.0.0', qty: 1 } }],
    attachments: [{ id: ATT1, part: { partId: 'test-spool', partVersion: '1.0.0', qty: 1 } }],
    ...patch,
  });
}

/** E2 (P-201, sub-category B, qty 2): one loose operating attachment of 100 kg. */
export function e2(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: E2,
    tag: 'P-201',
    qty: 2,
    subCategoryId: SUBCAT_B,
    attachments: [{ id: ATT2, loose: { description: 'Ladder', kg: 100, bucket: 'operating' } }],
    ...patch,
  });
}

/** The sender's project: E1 + E2, a rate card, references pack `acme-supports` v1.2.0. */
export function senderProject(patch: Partial<ProjectDoc> = {}): ProjectDoc {
  const p = project([e1(), e2()], patch);
  p.settings.rateCard = { currency: 'INR', material: [], fabrication: [], extras: [] };
  p.scoped.packs = [{ packId: PACK.id, name: PACK.name, version: PACK.version }];
  return p;
}

export { SUBCAT_A, SUBCAT_B, uid };

/** A deterministic id factory for copies: `uid('c1')`, `uid('c2')`, … */
export function idCounter(prefix = 'c'): () => string {
  let n = 0;
  return () => uid(`${prefix}${(++n).toString(16)}`);
}
