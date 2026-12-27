// One main material (PRD Q32, ADR-0117), on quick-start equipments and the shipped materials dataset.
import type { Equipment, MaterialSpec } from '@oet/tonnage-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEnvironment } from '../datasets/environment';
import { specChoices } from '../library/available';
import { DEFAULT_FORM_DEFAULTS } from '../store/defaults';
import { supportSpecOf, withMainMaterial } from './mainMaterial';
import { defaultQuickStart, quickStartEquipment } from './quickstart';
import { setFormDefault } from './settings';

let specs: readonly MaterialSpec[] = [];
beforeAll(async () => {
  specs = specChoices((await loadEnvironment()).env, []);
});

function column(plateSpecId: string, support: 'skirt' | 'legs' = 'skirt'): Equipment {
  let n = 0;
  return quickStartEquipment(
    { ...defaultQuickStart('vertical'), tag: 'C-101', plateSpecId, support },
    {
      newId: () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`,
      subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
      projectPlateSpecId: DEFAULT_FORM_DEFAULTS.plate,
      partVersion: () => '1.0.0',
      insulation: { density: 99.7, claddingKgPerM2: 2.195 },
    },
  );
}
const main = (e: Equipment, before?: string) => withMainMaterial(e, specs, DEFAULT_FORM_DEFAULTS, before);
const skirt = (e: Equipment) =>
  e.body.kind === 'vessel' ? e.body.elements.find((x) => x.type === 'skirt') : undefined;
const heads = (e: Equipment) =>
  e.body.kind === 'vessel' ? e.body.elements.filter((x) => x.type !== 'skirt') : [];

const SS_FORMS = {
  plate: 'sa-240-316-316l',
  forging: 'sa-182-f316l',
  pipe: 'sa-312-tp316l',
  bolting: 'sa-193-b8m',
};

describe('withMainMaterial', () => {
  it('a 316L column: flanges, pipe and studs 316L; skirt and its fittings carbon steel', () => {
    const e = main(column('sa-240-316-316l'));
    expect(e.formDefaultsOverride).toEqual(SS_FORMS);
    expect(skirt(e)?.materialSpecId).toBe('sa-516-70');
    expect(heads(e).map((x) => x.materialSpecId)).toEqual([undefined, undefined, undefined]);
    expect(e.supports.map((s) => s.part.materialSpecId)).toEqual(['sa-516-70', 'sa-516-70']);
  });

  it('a carbon steel vessel is left as it is', () => {
    const e = column('sa-516-70');
    expect(main(e)).toEqual(e);
    expect(supportSpecOf(e, specs, DEFAULT_FORM_DEFAULTS)).toBeUndefined();
  });

  it('changing the plate again replaces what the first plate set, and keeps what the user set', () => {
    // 316L → 304L in Settings, after the user chose B7 studs.
    const first = setFormDefault(main(column('sa-240-316-316l')), 'bolting', 'sa-193-b7');
    const next = main(setFormDefault(first, 'plate', 'sa-240-304-304l'), 'sa-240-316-316l');
    expect(next.formDefaultsOverride).toEqual({
      plate: 'sa-240-304-304l',
      forging: 'sa-182-f304l',
      pipe: 'sa-312-tp304l',
      bolting: 'sa-193-b7',
    });
  });

  it('back to carbon steel clears the forms again', () => {
    const e = setFormDefault(main(column('sa-240-316-316l')), 'plate', undefined);
    expect(main(e, 'sa-240-316-316l').formDefaultsOverride).toBeUndefined();
  });

  it('keeps a support material the user chose', () => {
    const e = column('sa-240-316-316l', 'legs');
    const own = {
      ...e,
      supports: e.supports.map((s) => ({ ...s, part: { ...s.part, materialSpecId: 'sa-240-316-316l' } })),
    };
    expect(main(own).supports[0]!.part.materialSpecId).toBe('sa-240-316-316l');
  });
});
