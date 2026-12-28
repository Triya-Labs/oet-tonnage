// Pick lists of the custom part sheet, from the data book as the project uses it.
import {
  defaultFormForKind,
  type DatasetIndex,
  type MaterialSpec,
  type Part,
  type PartPrimitive,
  type UnitSystem,
} from '@oet/tonnage-core';
import { sectionOptions } from '../library/sections';
import { t } from '../app/i18n';
import type { Typed } from './sheet';

const pipes = new WeakMap<DatasetIndex, ReadonlyMap<string, readonly string[]>>();

/** Pipe sizes of the pipe table, each with its schedules, in table order. */
export function pipeSizes(index: DatasetIndex | undefined): ReadonlyMap<string, readonly string[]> {
  if (!index) return new Map();
  let map = pipes.get(index);
  if (!map) {
    const made = new Map<string, string[]>();
    for (const r of index.datasets.get('pipe.b36')?.rows.values() ?? []) {
      const [size, schedule] = r.key.split('|') as [string, string];
      const list = made.get(size) ?? [];
      list.push(schedule);
      made.set(size, list);
    }
    map = made;
    pipes.set(index, map);
  }
  return map;
}

/** The schedule to keep when the pipe size changes: the same one if that size has it, else standard weight. */
export function scheduleFor(index: DatasetIndex | undefined, size: string, schedule: string): string {
  const list = pipeSizes(index).get(size) ?? [];
  return list.includes(schedule) || list.length === 0 ? schedule : list.includes('STD') ? 'STD' : list[0]!;
}

const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9.]/g, '');

/** A typed steel section as the data book names it: `ismc200` → `ISMC 200`. */
export function readSection(index: DatasetIndex | undefined, units: UnitSystem, text: string): Typed {
  const found = sectionOptions(index, units).find((o) => plain(o.value) === plain(text));
  if (found) return { ok: true, value: found.value };
  return {
    ok: false,
    message: t(text.trim() === '' ? 'customPart.error.empty' : 'customPart.error.section'),
  };
}

/** The section a new piece starts with: a common channel of the region. */
export function startSection(index: DatasetIndex | undefined, units: UnitSystem): string {
  const options = sectionOptions(index, units);
  const usual = units === 'metric' ? 'ISMC 100' : 'C4X5.4';
  return (options.find((o) => plain(o.value) === plain(usual)) ?? options[0])?.value ?? usual;
}

/** Specs a piece can be made of: those of its product form; for a rolled section the plate grades too. */
export function materialsFor(piece: PartPrimitive, specs: readonly MaterialSpec[]): MaterialSpec[] {
  const form = defaultFormForKind(piece.kind, piece.params);
  if (!form) return [];
  const own = specs.filter((s) => s.form === form);
  return form === 'section' ? [...own, ...specs.filter((s) => s.form === 'plate')] : own;
}

/** The material entry of a piece: a rolled section in a plate grade says so, or the calculation takes it for a slip. */
export function materialChange(
  piece: PartPrimitive,
  specs: readonly MaterialSpec[],
  id: string,
): Pick<PartPrimitive, 'materialSpecId' | 'form'> {
  const spec = specs.find((s) => s.id === id);
  const usual = defaultFormForKind(piece.kind, piece.params);
  return spec
    ? { materialSpecId: spec.id, form: spec.form === usual ? undefined : spec.form }
    : { materialSpecId: undefined, form: undefined };
}

/** Families whose parts are commonly given ordinary structural steel sections. */
const PLAIN_STEEL = ['cs', 'ltcs'];

/**
 * Rolled sections still in carbon steel in a part of stainless or another alloy: the lists have no section grade of that
 * metal, so the default stays. The sheet points them out, because a stainless beam bid as carbon steel costs the margin.
 */
export function oddSections(
  part: Part,
  plate: MaterialSpec | undefined,
  familyOf: (pieceId: string) => string | undefined,
): PartPrimitive[] {
  if (!plate || PLAIN_STEEL.includes(plate.familyId)) return [];
  return part.primitives.filter((p) => {
    const family = p.kind === 'section' && !p.materialSpecId ? familyOf(p.id) : undefined;
    return family !== undefined && family !== plate.familyId && p.params['kgPerM'] === undefined;
  });
}
