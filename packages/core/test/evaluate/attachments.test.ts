// Attachments and internals on an equipment (M9 step 5, docs/KERNEL.md §5.1, §15.10, §16.3, §16.16, ADR-0133): sizes from
// the attachment tables, what an item reads from the equipment, its nozzle, repeats, typed formulas, fitted at site.
// Drum: shell ID 2000 × 12 × 6000. The vendored parts and datasets.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createEvaluationContext,
  equipmentBindings,
  evaluateEquipment,
  parsePart,
  placedInstance,
  repeatLevels,
  type Equipment,
  type EvaluationEnvironment,
  type NozzleRow,
  type PartInstance,
  type ProjectDoc,
} from '../../src/index';
import { drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const json = (f: string): unknown => JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
const PARTS = readdirSync(join(ROOT, 'parts'))
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => {
    const r = parsePart(json(`parts/${f}`));
    return r.ok ? [r.part] : [];
  });
const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS },
  parts: { builtin: PARTS },
  datasets: buildDatasetIndex(
    readdirSync(ROOT)
      .filter((f) => /^(attach|pipe|section|bolting|flange)\..*json$/.test(f))
      .map(json),
  ).index,
};
const EQ = uid('d1');
const A1 = uid('a1');
const version = (id: string) => PARTS.find((p) => p.id === id)!.version;
const use = (id: string, patch: Partial<PartInstance> = {}): PartInstance => ({
  partId: `builtin.${id}`,
  partVersion: version(`builtin.${id}`),
  qty: 1,
  ...patch,
});
const nozzle = (id: string, patch: Partial<NozzleRow> = {}): NozzleRow => ({
  id,
  mark: 'M1',
  schedule: '40',
  qty: 1,
  nps: 24,
  cls: 150,
  flangeType: 'none',
  blind: false,
  davit: false,
  pad: false,
  ...patch,
});

function run(patch: Partial<Equipment>, projectPatch: Partial<ProjectDoc> = {}) {
  const eq = equipment({ id: EQ, type: 'vessel-horizontal', body: drumBody(), ...patch });
  return evaluateEquipment(createEvaluationContext(project([eq], projectPatch), ENV), eq).result;
}
const attached = (
  part: PartInstance,
  patch: Partial<Equipment> = {},
  projectPatch: Partial<ProjectDoc> = {},
) => {
  const r = run({ attachments: [{ id: A1, part }], ...patch }, projectPatch);
  return {
    r,
    line: r.lines.find((l) => l.sourceId === A1)!,
    use: r.parts!.find((p) => p.lineId === `${A1}:part`)!,
  };
};
const valueOf = (u: { inputs: { name: string; value: number }[] }, name: string) =>
  u.inputs.find((i) => i.name === name)!.value;

describe('what an item reads from the equipment (KERNEL §16.3)', () => {
  it('insulation, skirt, trays and tubes', () => {
    const body = drumBody();
    if (body.kind !== 'vessel') throw new Error('fixture');
    body.elements.push({
      id: uid('e2'),
      type: 'skirt',
      diameterBasis: 'ID',
      diameter: 2000,
      thickness: 10,
      length: 2500,
    });
    const layer = (id: string, thickness: number) => ({
      id,
      elementIds: [],
      kind: 'hot' as const,
      thickness,
      density: 120,
      claddingKgPerM2: 5,
      extraPct: 0,
    });
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body,
      insulation: [layer(uid('f1'), 50), layer(uid('f2'), 25)],
      internals: [
        // floor((5400 − 0) / 600) + 1 = 10 trays; 3 entered
        {
          id: uid('c1'),
          kind: 'trays',
          trayType: 'sieve',
          bottomElevation: 0,
          topElevation: 5400,
          spacing: 600,
        },
        {
          id: uid('c2'),
          kind: 'trays',
          trayType: 'valve',
          bottomElevation: 0,
          topElevation: 900,
          spacing: 450,
          count: 3,
        },
      ],
    });
    expect(equipmentBindings(eq)).toMatchObject({
      'shell.ID': 2000,
      'insulation.t': 75,
      'skirt.OD': 2020,
      'skirt.length': 2500,
      'trays.count': 13,
      'trays.spacing': 600,
    });
    expect(equipmentBindings(equipment({ id: EQ, body: drumBody() }))).toMatchObject({ 'insulation.t': 0 });
  });

  it('an item tied to a nozzle takes its size and class, and its level', () => {
    const n = nozzle(uid('b1'), { nps: 8, elevation: 1500 });
    // vortex breaker for NPS 8: 4 blades 203.2 × 228.6 × 9.175 = 13.382 kg
    const { r, line } = attached(use('vortex-breaker', { nozzleId: n.id }), { nozzles: [n] });
    expect(line.finishedKg).toBeCloseTo(4 * 203.2 * 228.6 * 9.175 * 7.85e-6, 6);
    expect(line.position?.axialMm).toBe(1500);
    expect(r.diagnostics.filter((d) => d.sourceId === A1)).toEqual([]);
  });

  it('a nozzle that is gone is said, and the default size is used', () => {
    const { r } = attached(use('vortex-breaker', { nozzleId: uid('b9') }));
    expect(r.diagnostics.map((d) => d.code)).toContain('evaluate.nozzle-unknown');
  });
});

describe('sizes from the attachment tables on an equipment (KERNEL §5.1)', () => {
  it('uses the table row, says so, and records it for a revision', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-horizontal',
      body: drumBody(),
      attachments: [{ id: A1, part: use('pipe-support') }],
    });
    const e = evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq);
    const p = e.result.parts![0]!;
    expect(p.inputs.find((i) => i.name === 'kg_each')).toMatchObject({ value: 14.97, source: 'selected' });
    expect(p.basis.join('\n')).toContain('size table, bracket for NPS 6 pipe full of water');
    expect(p.sizedBy).toBe('size table, bracket for NPS 6 pipe full of water');
    expect(Object.keys(e.resolved.datasetRows)).toContain('attach.pipe-support-std|1|6|12');
  });

  it('a weight typed in the data book is used', () => {
    const { line } = attached(
      use('pipe-support'),
      {},
      {
        scoped: {
          parts: [],
          specs: [],
          packs: [],
          datasetOverrides: [
            {
              id: uid('0'),
              dataset: 'attach.pipe-support-std',
              key: '1|6|12',
              values: { massKg: 21 },
            },
          ],
        },
      },
    );
    expect(line.finishedKg).toBeCloseTo(21, 9);
  });

  it('a single size changed in the data book moves every item of that kind', () => {
    // Nameplate bracket: the plate is 4.762 mm in the table; doubled, its plate weighs twice as much.
    const thk = (datasetOverrides: ProjectDoc['scoped']['datasetOverrides']) =>
      attached(
        use('nameplate-bracket'),
        {},
        { scoped: { parts: [], specs: [], packs: [], datasetOverrides } },
      );
    const plain = thk([]);
    expect(plain.use.inputs.find((i) => i.name === 'Plate_thickness')).toMatchObject({
      value: 4.762,
      source: 'selected',
    });
    const typed = { dataset: 'attach.detail-std', key: 'NAMEPLATE-BRACKET|THK', values: { valueMm: 9.524 } };
    const changed = thk([{ id: uid('0'), ...typed }]);
    expect(changed.use.inputs.find((i) => i.name === 'Plate_thickness')?.value).toBe(9.524);
    expect(changed.line.finishedKg).toBeGreaterThan(1.5 * plain.line.finishedKg);
  });

  it('warns when the item is larger than the table', () => {
    const { r } = attached(use('pipe-support', { inputValues: { NPS_pipe: 24 } }));
    const d = r.diagnostics.find((x) => x.code === 'attachment.beyond-table')!;
    expect(d.message).toBe(
      'Pipe support brackets: the table stops at NPS 18 pipe. Its largest size is used; type the sizes of your own design.',
    );
  });

  it('lifting lugs wait for the empty weight', () => {
    const { use: u, r } = attached(use('lifting-lug'));
    const lug = r.lines.find((l) => l.sourceId === A1)!;
    // the weight the lugs are sized for is the empty weight without the lugs
    const other = r.weights.empty.total - lug.finishedKg * (1 + lug.allowancePct);
    expect(valueOf(u, 'W')).toBeCloseTo(other, 6);
  });
});

describe('manhole davit ticked in the nozzle table (KERNEL §3)', () => {
  it('weighs the davit part for the size and class of the nozzle', () => {
    const r = run({ nozzles: [nozzle(uid('b1'), { davit: true, qty: 2 })] });
    const line = r.lines.find((l) => l.id === `${uid('b1')}:davit`)!;
    expect(line.label).toBe('M1 davit × 2');
    const u = r.parts!.find((p) => p.lineId === line.id)!;
    expect(valueOf(u, 'NPS')).toBe(24);
    expect(valueOf(u, 'NPS_arm')).toBe(2);
    expect(line.finishedKg).toBeGreaterThan(30);
    expect(r.diagnostics.filter((d) => d.path?.includes('davit'))).toEqual([]);
  });
});

describe('repeats (KERNEL §16.16)', () => {
  it('counts the levels', () => {
    expect(repeatLevels(0, 6000, 3000)).toBe(3);
    expect(repeatLevels(100, 6000, 3000)).toBe(2);
    expect(repeatLevels(0, 0, 500)).toBe(1);
    expect(repeatLevels(500, 0, 500)).toBe(1);
  });

  it('weighs qty × levels × around at the middle of the levels', () => {
    // clip 100 × 150 × 10 = 1.1775 kg; levels 500, 2500, 4500 → 3; 4 round the shell; qty 2 → 24
    const part = use('clip', { qty: 2, elevation: 500, repeat: { to: 5000, every: 2000, around: 4 } });
    const { line } = attached(part);
    expect(line.finishedKg).toBeCloseTo(24 * 1.1775, 9);
    expect(line.position?.axialMm).toBe(2500);
    expect(placedInstance(use('clip'))).toEqual(use('clip'));
  });
});

describe('typed formulas (KERNEL §15.10)', () => {
  it('works out a size from the vessel and keeps the automatic value beside it', () => {
    // weir height Shell_ID/4 = 500 instead of 1000: segment of Ø2000, 500 high
    const { use: u, line } = attached(
      use('baffle-plate', {
        inputFormulas: { Weir_height: 'Shell_ID/4' },
        inputValues: { Stiffeners_on_a_plate: 0 },
      }),
    );
    const h = u.inputs.find((i) => i.name === 'Weir_height')!;
    expect(h).toMatchObject({ value: 500, source: 'formula', auto: 1000 });
    const seg = 1000 ** 2 * Math.acos(0.5) - 500 * Math.sqrt(1000 ** 2 - 500 ** 2);
    expect(line.finishedKg).toBeCloseTo(seg * 8 * 7.85e-6, 6);
  });

  it('typed in inches means inches', () => {
    // Shell ID 2000 mm = 78.740 in; 78.740 / 4 - 2 = 17.685 in = 449.2 mm
    const { use: u } = attached(
      use('baffle-plate', { inputFormulas: { Weir_height: 'Shell_ID/4 - 2' }, inputFormulaUnit: 'in' }),
    );
    expect(valueOf(u, 'Weir_height')).toBeCloseTo(2000 / 4 - 2 * 25.4, 9);
  });

  it('can use a vessel size the part itself does not', () => {
    const { use: u } = attached(use('clip', { inputFormulas: { h: 'TL_to_TL/20' } }));
    expect(valueOf(u, 'h')).toBe(300);
  });

  it('a formula that does not work out is said, and the automatic size is used', () => {
    const { r, line } = attached(use('clip', { inputFormulas: { h: 'Shell_ID/' } }));
    expect(line.finishedKg).toBeCloseTo(1.1775, 9);
    expect(r.diagnostics.some((d) => d.severity === 'error' && d.sourceId === `${A1}:part`)).toBe(true);
  });
});

describe('fitted at site', () => {
  it('leaves the shop weights and stays in empty and operating', () => {
    const r = run({ attachments: [{ id: A1, part: use('clip'), shopFitted: false }] });
    const l = r.lines.find((x) => x.sourceId === A1)!;
    expect(l.buckets).toMatchObject({ fabrication: false, empty: true, operating: true, shopHydro: false });
  });
});
