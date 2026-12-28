// evaluatePart: one part use weighed on its own, for the part authoring test harness (docs/KERNEL.md §16.11,
// PRD §12.6, ADR-0050). Same materials, datasets and pack tables as evaluateEquipment; no equipment needed.
// Densities are the materials fixture's (carbon steel 7850 kg/m³). Expected values are derived by hand.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  evaluatePart,
  type EvaluationEnvironment,
  type Part,
} from '../../src/index';
import { PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { PACK, SADDLE } from '../fixtures/parts';

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  packs: [PACK],
  datasets: buildDatasetIndex([PIPE]).index,
};

const ctx = (patch = {}) => createEvaluationContext(project([], patch), ENV);
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

// SADDLE at shell OD 3000, shell t 12: step table D = 3000 → row 2800: h_web 450, ribs 4; t = max(12, 8) = 12.
//   web   900 × 450 = 405 000 mm² × 12 mm = 4.86e6 mm³ = 0.00486 m³ × 7850 = 38.151 kg
//   base  950 × 200 = 190 000 mm² × 12 mm = 2.28e6 mm³ = 0.00228 m³ × 7850 = 17.898 kg
//   ribs  4 × 3.5 = 14 kg
//   hole  π/4 × 50² = 1963.495 mm² × 12 = 23 561.94 mm³ × 7850e-9 = 0.1849612 kg × −2 = −0.3699225 kg
//   Σ = 38.151 + 17.898 + 14 − 0.3699225 = 69.6790775 kg
const HOLE_KG = (Math.PI / 4) * 50 ** 2 * 12 * 7850e-9;
const SADDLE_3000_KG = 38.151 + 17.898 + 14 - 2 * HOLE_KG;
const BINDINGS = { 'shell.OD': 3000, 'shell.t': 12 } as const;

describe('evaluatePart (part authoring test harness, KERNEL §16.11)', () => {
  it('weighs each primitive and the part at the entered bindings', () => {
    const ev = evaluatePart(ctx(), SADDLE, { qty: 1 }, { bindings: BINDINGS });
    expect(ev.primitives.map((p) => p.id)).toEqual([
      'preview:web',
      'preview:base',
      'preview:ribs',
      'preview:hole',
    ]);
    close(ev.primitives[0]!.finishedKg, 38.151);
    close(ev.primitives[1]!.finishedKg, 17.898);
    close(ev.primitives[2]!.finishedKg, 14);
    close(ev.primitives[3]!.finishedKg, -2 * HOLE_KG);
    close(ev.finishedKg, SADDLE_3000_KG);
    expect(ev.primitives[0]).toMatchObject({ lineId: 'preview', kind: 'plate-rect', qty: 1 });
    expect(ev.primitives[0]!.material).toMatchObject({ form: 'plate' });
    expect(ev.diagnostics).toEqual([]);
  });

  it('takes the materials of the equipment and of the instance, as on the equipment itself', () => {
    // The web alone is 0.00486 m³: SS 316L 8000 kg/m³ → 38.88 kg; on the project's carbon steel 38.151 kg.
    const ss = BUILTIN_SPECS.find((s) => s.form === 'plate' && s.familyId.startsWith('ss'))!;
    const rho = FAMILIES.find((f) => f.id === ss.familyId)!.density!;
    const onSs = evaluatePart(
      ctx(),
      SADDLE,
      { qty: 1 },
      { bindings: BINDINGS, formDefaults: { plate: ss.id } },
    );
    close(onSs.primitives[0]!.finishedKg, 0.00486 * rho);
    const chosen = evaluatePart(ctx(), SADDLE, { qty: 1, materialSpecId: ss.id }, { bindings: BINDINGS });
    close(chosen.primitives[0]!.finishedKg, 0.00486 * rho);
  });

  it('reports where each input came from and the basis lines', () => {
    const ev = evaluatePart(ctx(), SADDLE, { qty: 1 }, { bindings: BINDINGS });
    expect(ev.expansion.inputs.map(({ name, value, source }) => [name, value, source])).toEqual([
      ['D', 3000, 'binding'],
      ['t_shell', 12, 'binding'],
      ['h_web', 450, 'table'],
      ['ribs', 4, 'table'],
    ]);
    expect(ev.expansion.basis).toContain('web.w = 0.3*D = 0.3*3000 = 900');
    // Line basis: one entry per primitive with its local id, then the sum.
    expect(ev.basis.startsWith('web: ')).toBe(true);
    expect(ev.basis).toContain('⇒ 69.68 kg');
  });

  it('multiplies by the instance qty and lets entered values win over tables and bindings', () => {
    // qty 2 doubles every primitive: 2 × 69.6790775 = 139.358155 kg.
    close(evaluatePart(ctx(), SADDLE, { qty: 2 }, { bindings: BINDINGS }).finishedKg, 2 * SADDLE_3000_KG);
    // h_web entered as 500: web 900 × 500 × 12 = 5.4e6 mm³ × 7850e-9 = 42.39 kg (+4.239 kg vs the table's 450).
    const ev = evaluatePart(ctx(), SADDLE, { qty: 1, inputValues: { h_web: 500 } }, { bindings: BINDINGS });
    close(ev.primitives[0]!.finishedKg, 42.39);
    expect(ev.expansion.inputs[2]).toMatchObject({ name: 'h_web', value: 500, source: 'entered' });
  });

  it('without bindings the defaults are used and each bound input warns', () => {
    // D = 2000 → row 2000: h_web 350, ribs 3; t = max(10, 8) = 10.
    //   web 600 × 350 × 10 = 2.1e6 mm³ × 7850e-9 = 16.485 kg
    const ev = evaluatePart(ctx(), SADDLE, { qty: 1 });
    close(ev.primitives[0]!.finishedKg, 16.485);
    expect(codes(ev.diagnostics)).toEqual(['part.binding-missing', 'part.binding-missing']);
  });

  it('uses the pack tables of the packs the project references', () => {
    // Pack saddle_dims replaces the part's: every D → row 0: h_web 600, ribs 6 (fixtures/parts PACK).
    //   web 900 × 600 × 12 = 6.48e6 mm³ × 7850e-9 = 50.868 kg; ribs 6 × 3.5 = 21 kg
    const c = ctx({
      scoped: {
        parts: [],
        datasetOverrides: [],
        specs: [],
        packs: [{ packId: 'acme-supports', name: 'ACME supports', version: '1.2.0' }],
      },
    });
    const ev = evaluatePart(c, SADDLE, { qty: 1 }, { bindings: BINDINGS });
    close(ev.primitives[0]!.finishedKg, 50.868);
    close(ev.primitives[2]!.finishedKg, 21);
    expect(ev.expansion.provenance).toContainEqual({
      source: 'pack acme-supports',
      datasetVersion: '1.2.0',
      layer: 'pack',
      rowId: 'saddle_dims|0',
    });
  });

  it('a draft with a typo weighs that primitive 0 and says where; the rest still weigh', () => {
    const draft: Part = {
      ...SADDLE,
      primitives: [
        { ...SADDLE.primitives[0]!, params: { w: '0.3*DD', h: 'h_web', t: 10 } },
        SADDLE.primitives[2]!,
      ],
    };
    const ev = evaluatePart(ctx(), draft, { qty: 1 }, { bindings: BINDINGS });
    expect(ev.primitives[0]!.finishedKg).toBe(0);
    close(ev.primitives[1]!.finishedKg, 14);
    close(ev.finishedKg, 14);
    expect(ev.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'expr.unknown-identifier',
        sourceId: 'preview:web',
        path: 'params.w',
      }),
    );
  });

  it('a part that only removes material is floored at 0 kg with a warning', () => {
    const hole: Part = { ...SADDLE, tables: [], primitives: [SADDLE.primitives[3]!] };
    const ev = evaluatePart(ctx(), hole, { qty: 1 }, { bindings: BINDINGS });
    close(ev.primitives[0]!.finishedKg, -2 * HOLE_KG);
    expect(ev.finishedKg).toBe(0);
    expect(codes(ev.diagnostics)).toContain('line.negative-mass');
  });

  it('uses a custom id prefix', () => {
    const ev = evaluatePart(ctx(), SADDLE, { qty: 1 }, { bindings: BINDINGS, id: 'draft' });
    expect(ev.primitives[0]!.id).toBe('draft:web');
    expect(ev.primitives[0]!.lineId).toBe('draft');
  });

  it('agrees with evaluateEquipment for the same part on a support row', () => {
    const SUP = uid('51');
    const eq = equipment({
      id: uid('e1'),
      supports: [{ id: SUP, part: { partId: SADDLE.id, partVersion: SADDLE.version, qty: 1 } }],
    });
    const env = { ...ENV, parts: { builtin: [SADDLE] } };
    const c = createEvaluationContext(project([eq]), env);
    const line = evaluateEquipment(c, eq).result.lines[0]!;
    // Custom body: no shell bindings, so the part uses its defaults on both paths.
    const ev = evaluatePart(c, SADDLE, { qty: 1 });
    close(ev.finishedKg, line.finishedKg);
  });

  it('is deterministic', () => {
    const a = evaluatePart(ctx(), SADDLE, { qty: 1 }, { bindings: BINDINGS });
    const b = evaluatePart(ctx(), SADDLE, { qty: 1 }, { bindings: BINDINGS });
    expect(a).toEqual(b);
  });
});
