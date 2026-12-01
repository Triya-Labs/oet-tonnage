// The sample project (PRD §22 First run): a horizontal drum and a tray column, taken from the two reference
// cases so every number in it was derived by hand (reference-cases/*/README.md) and checked on every build.
// The app writes no weights of its own. Each call returns a fresh editable copy with new ids, so "Open
// sample project" doubles as the template the PRD asks for (ADR-0047).
import { migrate, type ProjectDoc } from '@oet/tonnage-core';
import columnCase from '../../../../reference-cases/column-trays-ss/case.json';
import drumCase from '../../../../reference-cases/drum-horizontal-cs/case.json';

export const SAMPLE_PROJECT_NAME = 'Sample project: drum and column';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `value` with every UUID string replaced by a fresh id (the same old id always maps to the same new one). */
function remapIds<T>(value: T, newId: () => string, map = new Map<string, string>()): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (!UUID.test(v)) return v;
      if (!map.has(v)) map.set(v, newId());
      return map.get(v);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

export interface SampleOptions {
  newId: () => string;
  /** ISO date-time. */
  now: string;
}

/** A reference case as a current-schema project; the cases are fixtures of the kernel and always migrate. */
function load(raw: unknown): ProjectDoc {
  const m = migrate(raw);
  if (!m.ok) throw new Error(`Reference case does not migrate: ${m.error.message}`);
  return m.doc;
}

export function createSampleProject({ newId, now }: SampleOptions): ProjectDoc {
  // Each case is remapped on its own: both fixtures reuse the same equipment ids.
  const drum = remapIds(load(drumCase), newId);
  const column = remapIds(load(columnCase), newId);
  // Project settings are the drum's (carbon steel); the column keeps its stainless defaults as an equipment
  // override, which is exactly what its reference case weighs.
  const columnEquipment = {
    ...column.equipment[0]!,
    formDefaultsOverride: column.settings.formDefaults,
  };
  return {
    ...drum,
    id: newId(),
    name: SAMPLE_PROJECT_NAME,
    createdAt: now,
    updatedAt: now,
    subCategories: [
      { ...column.subCategories[0]!, order: 0 },
      { ...drum.subCategories[0]!, name: 'Vessels', order: 1 },
    ],
    equipment: [drum.equipment[0]!, columnEquipment],
    snapshots: [],
  };
}
