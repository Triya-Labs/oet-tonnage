// The material of a part instance, and the warning for flanges and pipe left on another family than the plate
// (docs/KERNEL.md §14.6, PRD Q32, ADR-0117). Densities are the materials fixture's: cs 7850, ss316 8000 kg/m³.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  type Equipment,
} from '../../src/index';
import { PIPE } from '../datasets/fixtures';
import { drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { PACK, SADDLE } from '../fixtures/parts';

const ENV = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  packs: [PACK],
  datasets: buildDatasetIndex([PIPE]).index,
};
const SUPPORT = uid('51');

function run(materialSpecId: string | undefined, override: Equipment['formDefaultsOverride']) {
  const eq = equipment({
    id: uid('e0'),
    type: 'vessel-horizontal',
    body: drumBody(),
    ...(override && { formDefaultsOverride: override }),
    supports: [
      {
        id: SUPPORT,
        part: {
          partId: SADDLE.id,
          partVersion: SADDLE.version,
          qty: 1,
          ...(materialSpecId && { materialSpecId }),
        },
      },
    ],
  });
  const r = evaluateEquipment(
    createEvaluationContext(
      project([eq], { scoped: { parts: [SADDLE], datasetOverrides: [], specs: [], packs: [] } }),
      ENV,
    ),
    eq,
  );
  const web = r.result.primitives!.find((p) => p.lineId.startsWith(SUPPORT) && p.id.endsWith('web'))!;
  const body = r.result.primitives!.find((p) => p.lineId === `${uid('e1')}:element`)!;
  return { r, web, body };
}

describe('material of a part instance', () => {
  it('a carbon steel saddle under a 316L vessel weighs at 7850, not 8000', () => {
    const own = run('sa-516-70', { plate: 'sa-240-316l' });
    const inherited = run(undefined, { plate: 'sa-240-316l' });
    expect(own.body.material!.specId).toBe('sa-240-316l');
    expect(own.web.material).toMatchObject({ specId: 'sa-516-70' });
    expect(inherited.web.material).toMatchObject({ specId: 'sa-240-316l' });
    // Same volume, so the weights are in the ratio of the densities: 7850 / 8000 = 0.98125.
    expect(own.web.finishedKg / inherited.web.finishedKg).toBeCloseTo(0.98125, 12);
  });

  it('an unknown material is a warning on its cell and the equipment material is used', () => {
    const { r, web } = run('nope', { plate: 'sa-240-316l' });
    expect(web.material!.specId).toBe('sa-240-316l');
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'material.unknown',
        sourceId: SUPPORT,
        path: 'supports.0.part.materialSpecId',
      }),
    );
  });
});
