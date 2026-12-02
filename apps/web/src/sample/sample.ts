// The sample project (PRD §22 First run, ADR-0047 amended by ADR-0105): one piece of equipment of each type,
// taken from the reference cases so every number in it was derived by hand (reference-cases/*/README.md) and
// checked on every build. The kettle is built by the kettle quick-start from the form's own defaults (ADR-0105);
// reference-cases/kettle-reboiler is that same equipment, so its weights are checked too. The app writes no
// weights of its own. Each call returns a fresh editable copy with new ids, so "Open sample project" doubles as
// the template the PRD asks for.
import { migrate, type Equipment, type ProjectDoc } from '@oet/tonnage-core';
import { defaultKettleQuickStart, kettleQuickStartEquipment } from '../builders/exchangerQuickstart';
import type { PartVersion } from '../builders/exchanger';
import { remapIds } from '../store/ids';
import { SAMPLE_PROJECT_NAME } from './name';
import columnCase from '../../../../reference-cases/column-trays-ss/case.json';
import customCase from '../../../../reference-cases/custom-lump/case.json';
import drumCase from '../../../../reference-cases/drum-horizontal-cs/case.json';
import exchangerCase from '../../../../reference-cases/exchanger-aes/case.json';
import hairpinCase from '../../../../reference-cases/hairpin-double-pipe/case.json';
import reactorCase from '../../../../reference-cases/jacketed-reactor/case.json';
import siloCase from '../../../../reference-cases/silo-hopper/case.json';
import sphereCase from '../../../../reference-cases/sphere-storage/case.json';
import tankCase from '../../../../reference-cases/tank-api650-cone/case.json';

export { SAMPLE_PROJECT_NAME };

/** Tag of the kettle reboiler the sample builds from the quick-start form (ADR-0105; case `kettle-reboiler`). */
export const SAMPLE_KETTLE_TAG = 'E-301';

export interface SampleOptions {
  newId: () => string;
  /** ISO date-time. */
  now: string;
  /** Version of each built-in part (the loaded environment's), for the kettle's bundle hardware. */
  partVersion: PartVersion;
}

/** The reference case each sample equipment is taken from, in tree order; the tag is the case's own. */
export const SAMPLE_CASES = [
  { tag: 'V-101', slug: 'drum-horizontal-cs', raw: drumCase, group: 'Vessels' },
  { tag: 'C-101', slug: 'column-trays-ss', raw: columnCase, group: 'Columns' },
  { tag: 'R-301', slug: 'jacketed-reactor', raw: reactorCase, group: 'Reactors' },
  { tag: 'E-201', slug: 'exchanger-aes', raw: exchangerCase, group: 'Exchangers' },
  { tag: 'E-401', slug: 'hairpin-double-pipe', raw: hairpinCase, group: 'Hairpin exchangers' },
  { tag: 'T-301', slug: 'tank-api650-cone', raw: tankCase, group: 'Tanks' },
  { tag: 'TK-501', slug: 'sphere-storage', raw: sphereCase, group: 'Spheres' },
  { tag: 'S-401', slug: 'silo-hopper', raw: siloCase, group: 'Silos' },
  { tag: 'AC-101', slug: 'custom-lump', raw: customCase, group: 'Packaged items' },
] as const;

/** A reference case as a current-schema project; the cases are fixtures of the kernel and always migrate. */
function load(raw: unknown): ProjectDoc {
  const m = migrate(raw);
  if (!m.ok) throw new Error(`Reference case does not migrate: ${m.error.message}`);
  return m.doc;
}

const KETTLE_GROUP = 'Kettle exchangers';

export function createSampleProject({ newId, now, partVersion }: SampleOptions): ProjectDoc {
  // Project settings are the tank's: they differ from the other cases only in the plate lap allowance, which
  // only tank bottoms and roofs read. The column keeps its stainless defaults as an equipment override, which is
  // what its reference case weighs.
  const tank = load(tankCase);
  const drumDefaults = load(drumCase).settings.formDefaults;
  const subCategories: ProjectDoc['subCategories'] = [];
  const equipment: Equipment[] = [];
  const scoped: ProjectDoc['scoped'] = { parts: [], datasetOverrides: [], specs: [], packs: [] };
  const groupId = (name: string): string => {
    let g = subCategories.find((s) => s.name === name);
    if (!g) {
      g = { id: newId(), name, order: subCategories.length };
      subCategories.push(g);
    }
    return g.id;
  };

  for (const c of SAMPLE_CASES) {
    // Each case is remapped on its own: the fixtures reuse the same ids.
    const doc = remapIds(load(c.raw), newId);
    const eq = doc.equipment[0]!;
    const sameDefaults = JSON.stringify(doc.settings.formDefaults) === JSON.stringify(drumDefaults);
    equipment.push({
      ...eq,
      subCategoryId: groupId(c.group),
      ...(sameDefaults ? {} : { formDefaultsOverride: doc.settings.formDefaults }),
    });
    for (const p of doc.scoped.parts) {
      if (!scoped.parts.some((q) => q.id === p.id && q.version === p.version)) scoped.parts.push(p);
    }
    scoped.datasetOverrides.push(...doc.scoped.datasetOverrides);
    scoped.specs.push(...doc.scoped.specs);
    if (c.tag === 'E-201') {
      // The kettle follows its sibling exchanger in the tree.
      equipment.push(kettle({ newId, now, partVersion }, groupId(KETTLE_GROUP)));
    }
  }

  return {
    ...tank,
    id: newId(),
    name: SAMPLE_PROJECT_NAME,
    createdAt: now,
    updatedAt: now,
    subCategories,
    equipment,
    scoped,
    snapshots: [],
  };
}

function kettle({ newId, partVersion }: SampleOptions, subCategoryId: string): Equipment {
  return kettleQuickStartEquipment(defaultKettleQuickStart(SAMPLE_KETTLE_TAG), {
    newId,
    subCategoryId,
    partVersion,
  });
}
