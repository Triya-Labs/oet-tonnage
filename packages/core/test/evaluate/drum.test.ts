// The default builders together on a horizontal drum shaped like the M1.12 `drum-horizontal-cs` case
// (TESTING §2: 2000 ID × 12, 2:1 heads, 2 saddles, nozzles, insulation). Each component's arithmetic is
// worked by hand in body/nozzles/insulation/evaluate tests; this checks that the sections compose: every row
// becomes a line, nothing is reported unbuilt, the weights are the sums of the lines, and runs are equal.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  createNozzleBuilder,
  evaluateEquipment,
  type Equipment,
  type EvaluationEnvironment,
} from '../../src/index';
import { BOLTING, FLANGE, PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { SADDLE } from '../fixtures/parts';

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  parts: { builtin: [SADDLE] },
  datasets: buildDatasetIndex([PIPE, FLANGE, BOLTING]).index,
  builders: { nozzles: createNozzleBuilder({ flangeCatalogue: 'testcat' }) },
};

const EQ = uid('e0');
const [H1, SH, H2] = [uid('e1'), uid('e2'), uid('e3')];

function drum(): Equipment {
  const head = (id: string) =>
    ({
      id,
      type: 'head-ellip',
      diameterBasis: 'ID',
      diameter: 2000,
      thickness: 14,
      straightFlange: 50,
    }) as const;
  return equipment({
    id: EQ,
    type: 'vessel-horizontal',
    maturity: 'detailed',
    body: {
      kind: 'vessel',
      orientation: 'horizontal',
      elements: [
        head(H1),
        { id: SH, type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 5900 },
        head(H2),
      ],
    },
    nozzles: [1, 2, 3].map((k) => ({
      id: uid(`a${k}`),
      mark: `N${k}`,
      qty: 1,
      nps: 6,
      cls: 150,
      flangeType: 'WN' as const,
      schedule: '40',
      blind: k === 3,
      davit: false,
      elementId: k === 2 ? H1 : SH,
    })),
    supports: [{ id: uid('51'), part: { partId: 'test-saddle', partVersion: '1.0.0', qty: 2 } }],
    insulation: [
      {
        id: uid('b1'),
        elementIds: [],
        kind: 'hot',
        thickness: 50,
        density: 100,
        claddingKgPerM2: 5,
        extraPct: 0.1,
      },
    ],
    liquids: [{ levelPct: 0.5, density: 800 }],
  });
}

function run() {
  const eq = drum();
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

describe('default builders on a horizontal drum', () => {
  const r = run();

  it('lines in section order: elements, nozzles (+ bolting for the blind), saddles, insulation, liquids', () => {
    expect(r.lines.map((l) => `${l.source}:${l.category}`)).toEqual([
      'elements:pressure',
      'elements:pressure',
      'elements:pressure',
      'nozzles:nozzle',
      'nozzles:nozzle',
      'nozzles:nozzle',
      'nozzles:bolting',
      'supports:support',
      'insulation:insulation',
      'liquid:liquid',
      'liquid:test-water',
      'liquid:test-water',
    ]);
  });

  it('nothing is reported unbuilt or as an error; no maturity warning with nozzles and supports', () => {
    const codes = r.diagnostics.map((d) => d.code);
    expect(codes).not.toContain('evaluate.builder-missing');
    expect(codes).not.toContain('evaluate.volume-missing');
    expect(codes).not.toContain('maturity.mismatch');
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('fabrication = Σ of lines whose fabrication flag is on; heads carry an ordered mass', () => {
    const fab = r.lines.filter((l) => l.buckets.fabrication).reduce((s, l) => s + l.finishedKg, 0);
    expect(Math.abs(r.weights.fabrication.modelled - fab)).toBeLessThan(1e-9 * fab);
    expect(r.lines[0]!.orderedKg).toBeGreaterThan(r.lines[0]!.finishedKg);
    expect(r.lines[1]!.orderedKg).toBeUndefined();
    // insulation is operating-only (PRD §6): operating ≥ empty + insulation
    const ins = r.lines.find((l) => l.category === 'insulation')!;
    expect(r.weights.operating.modelled).toBeGreaterThan(r.weights.empty.modelled + ins.finishedKg);
  });

  it('is deterministic', () => {
    expect(run()).toEqual(r);
  });
});
