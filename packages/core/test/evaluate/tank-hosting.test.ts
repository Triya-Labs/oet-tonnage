// Tank hosting, M6 item 8 (docs/KERNEL.md §7.10, ADR-0076): nozzles and manways on the shell courses, the roof and the
// bottom, placed by elevation; insulation over the shell and roof; heating coils and dip pipes through the piping
// list. Dataset rows are the synthetic fixtures of test/datasets/fixtures.ts (pipe 6|40: OD 100, wall 10 →
// 7.065π kg/m; flange.testcat 6|150|WN 10 kg), not catalogue data. Settings fixture: projection ≤ 12" → 200 mm,
// pad OD = 2 × neck OD at the host thickness, cut-out on. ρ: carbon steel 7850, SA-240 316L 8000 kg/m³.
// Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  InsulationLayerSchema,
  buildDatasetIndex,
  createEvaluationContext,
  createNozzleBuilder,
  evaluateEquipment,
  tankInsulationAreas,
  tankInsulationThickness,
  tankNozzleHost,
  type Equipment,
  type EvaluationEnvironment,
  type InsulationLayer,
  type NozzleRow,
  type PipingItem,
  type TankBody,
} from '../../src/index';
import { FLANGE, PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PIPE, FLANGE]).index,
  builders: { nozzles: createNozzleBuilder({ flangeCatalogue: 'testcat' }) },
};

const EQ = uid('e0');
const N1 = uid('a1');
const L1 = uid('b1');
const P1 = uid('c1');
const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

/**
 * Tank ID 9988; course 1 h 2000 t 10 in SA-240 316L, course 2 h 2000 t 6 (CS); shell height 4000. Roof edge
 * Dr = 9988 + 2 × 6 = 10 000, Rr = 5000. Cone roof t 8, slope 0.75. Bottom sketch plates t 12.
 */
function body(patch: Partial<TankBody> = {}): TankBody {
  return {
    kind: 'tank',
    diameter: 9988,
    courses: [
      { height: 2000, thickness: 10, materialSpecId: 'sa-240-316l' },
      { height: 2000, thickness: 6 },
    ],
    plateLength: 8000,
    bottom: { type: 'flat', sketchThickness: 12 },
    roof: { type: 'cone-self', thickness: 8, slope: 0.75 },
    windGirders: [],
    ...patch,
  };
}

function tank(patch: Partial<Equipment> = {}): Equipment {
  return equipment({
    id: EQ,
    type: 'tank',
    tag: 'T-101',
    body: body(),
    hydrotest: { shopFill: 'none', siteFill: 'full' },
    ...patch,
  });
}

function run(eq: Equipment) {
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}

function nozzle(patch: Partial<NozzleRow> = {}): NozzleRow {
  return {
    id: N1,
    mark: 'N1',
    qty: 1,
    nps: 6,
    cls: 150,
    flangeType: 'WN',
    schedule: '40',
    blind: false,
    davit: false,
    ...patch,
  };
}

describe('tankNozzleHost: the surface a nozzle sits on, from its elevation (KERNEL §7.10)', () => {
  const b = body();
  it('inside a course band → that course (bottom edge inclusive), its thickness and material', () => {
    expect(tankNozzleHost(b, 1000)).toEqual({
      surface: 'shell',
      courseIndex: 0,
      thicknessMm: 10,
      materialSpecId: 'sa-240-316l',
    });
    expect(tankNozzleHost(b, 0)).toMatchObject({ surface: 'shell', courseIndex: 0 });
  });
  it('on a seam (2000) → the upper course; at the top of the shell (4000) → the top course', () => {
    expect(tankNozzleHost(b, 2000)).toEqual({ surface: 'shell', courseIndex: 1, thicknessMm: 6 });
    expect(tankNozzleHost(b, 4000)).toEqual({ surface: 'shell', courseIndex: 1, thicknessMm: 6 });
  });
  it('above the shell (4000.1) → the roof, roof plate t 8', () => {
    expect(tankNozzleHost(b, 4000.1)).toEqual({ surface: 'roof', thicknessMm: 8 });
  });
  it('below the top of the bottom plate (−1) → the bottom, sketch plate t 12', () => {
    expect(tankNozzleHost(b, -1)).toEqual({ surface: 'bottom', thicknessMm: 12 });
  });
  it('no elevation → the bottom course', () => {
    expect(tankNozzleHost(b, undefined)).toMatchObject({ surface: 'shell', courseIndex: 0, thicknessMm: 10 });
  });
});

describe('tank nozzles through evaluateEquipment', () => {
  const line = (r: ReturnType<typeof run>) => r.lines.find((l) => l.id === `${N1}:nozzle`)!;
  const prim = (r: ReturnType<typeof run>, part: string) =>
    r.primitives!.find((p) => p.id === `${N1}:nozzle:${part}`)!;

  /**
   * Shell nozzle at 1000 on course 1 (t 10, 316L):
   *   neck L = 200 + 10 = 210 mm: 0.21 × 7.065π = 1.48365π kg; flange 10 kg;
   *   pad annulus OD 200 / ID 100 × t 10 (CS): π/4 × (200² − 100²) × 10 = 75 000π mm³ = 7.5e-5π m³ × 7850 = 0.58875π;
   *   cut-out −π/4 × 100² × 10 = −25 000π mm³ = −2.5e-5π m³ × 8000 (course material 316L) = −0.2π.
   *   Line = 1.48365π + 0.58875π − 0.2π + 10 = 1.8724π + 10 kg.
   */
  it('a shell nozzle on course 1: neck through t 10, pad t 10, cut-out in the course material', () => {
    const r = run(tank({ nozzles: [nozzle({ elevation: 1000 })] }));
    close(line(r).finishedKg, 1.8724 * PI + 10);
    close(prim(r, 'neck').finishedKg, 1.48365 * PI);
    close(prim(r, 'cutout').finishedKg, -0.2 * PI);
    expect(prim(r, 'cutout').material?.specId).toBe('sa-240-316l');
    expect(prim(r, 'neck').basis).toContain('shell course 1');
    expect(codes(r.diagnostics)).not.toContain('nozzle.shell-missing');
  });

  /**
   * On the seam at 2000 → course 2 (t 6, CS): neck 206 mm = 0.206 × 7.065π = 1.45539π; pad 45 000π mm³ × 7850e-9 =
   * 0.35325π; cut-out −15 000π mm³ × 7850e-9 = −0.11775π. Line = 1.69089π + 10.
   */
  it('a nozzle on the seam goes on the upper course: 1.69089π + 10 kg', () => {
    const r = run(tank({ nozzles: [nozzle({ elevation: 2000 })] }));
    close(line(r).finishedKg, 1.69089 * PI + 10);
  });

  /**
   * Roof nozzle at 4500 (above the 4000 shell) on the roof plate t 8: neck 208 mm = 0.208 × 7.065π = 1.46952π;
   * pad 60 000π mm³ × 7850e-9 = 0.471π; cut-out −20 000π mm³ × 7850e-9 = −0.157π (plate form-default, CS).
   * Line = 1.78352π + 10.
   */
  it('a roof nozzle: neck, pad and cut-out at the roof plate thickness: 1.78352π + 10 kg', () => {
    const r = run(tank({ nozzles: [nozzle({ elevation: 4500 })] }));
    close(line(r).finishedKg, 1.78352 * PI + 10);
    expect(prim(r, 'cutout').material?.specId).not.toBe('sa-240-316l');
    expect(prim(r, 'neck').basis).toContain('roof');
  });

  /**
   * Bottom nozzle (drain sump) at −200 through the sketch plate t 12: neck 212 = 0.212 × 7.065π = 1.49778π; pad
   * 90 000π mm³ × 7850e-9 = 0.7065π; cut-out −30 000π mm³ × 7850e-9 = −0.2355π. Line = 1.96878π + 10.
   */
  it('a bottom nozzle through the sketch plate: 1.96878π + 10 kg', () => {
    const r = run(tank({ nozzles: [nozzle({ elevation: -200 })] }));
    close(line(r).finishedKg, 1.96878 * PI + 10);
    expect(prim(r, 'neck').basis).toContain('bottom');
  });

  it('no elevation: on the bottom course (as course 1 above) with info tank.nozzle-elevation-missing', () => {
    const r = run(tank({ nozzles: [nozzle()] }));
    close(line(r).finishedKg, 1.8724 * PI + 10);
    const d = r.diagnostics.find((x) => x.code === 'tank.nozzle-elevation-missing')!;
    expect(d).toMatchObject({ severity: 'info', sourceId: N1, path: 'nozzles.0.elevation' });
  });

  it('an element id on a tank nozzle is a warning; the elevation still places it, no shell-missing', () => {
    const r = run(tank({ nozzles: [nozzle({ elevation: 4500, elementId: uid('ff') })] }));
    close(line(r).finishedKg, 1.78352 * PI + 10);
    const d = r.diagnostics.find((x) => x.code === 'evaluate.element-unknown')!;
    expect(d).toMatchObject({ severity: 'warning', path: 'nozzles.0.elementId' });
    expect(codes(r.diagnostics)).not.toContain('nozzle.shell-missing');
  });

  /**
   * A shell manway 6" (the fixture pipe) × 2 with a typed pad OD 400 × t 12 at 500: pad π/4 × (400² − 100²) × 12 =
   * 450 000π mm³ × 7850e-9 = 3.5325π each; neck 210 mm 1.48365π; cut-out −0.2π; × 2 →
   * 2 × (1.48365π + 3.5325π − 0.2π + 10) = 9.6323π + 20 kg.
   */
  it('a manway with a typed reinforcing plate, qty 2: 9.6323π + 20 kg', () => {
    const r = run(
      tank({ nozzles: [nozzle({ mark: 'M1', qty: 2, elevation: 500, pad: { od: 400, thickness: 12 } })] }),
    );
    close(line(r).finishedKg, 9.6323 * PI + 20);
  });

  it('validates and is deterministic', () => {
    const eq = tank({ nozzles: [nozzle({ elevation: 1000 }), nozzle({ id: uid('a2'), elevation: 4500 })] });
    const r = run(eq);
    expect(EquipmentResultSchema.safeParse(r).success).toBe(true);
    expect(run(eq)).toEqual(r);
  });
});

function layer(patch: Partial<InsulationLayer> = {}): InsulationLayer {
  return {
    id: L1,
    elementIds: [],
    kind: 'hot',
    thickness: 50,
    density: 100,
    claddingKgPerM2: 5,
    extraPct: 0,
    ...patch,
  };
}

describe('tankInsulationAreas: shell and roof outside surfaces grown by the insulation (KERNEL §7.10)', () => {
  /**
   * t_ins 50. Shell: course 1 OD 9988 + 20 = 10 008 → + 100 = 10 108: π × 10.108 × 2 = 20.216π m²;
   * course 2 OD 10 000 → 10 100: π × 10.1 × 2 = 20.2π m². Shell 40.416π m².
   * Cone roof slope 0.75, R' = Rr + t_ins = 5050: π·R'²·√(1 + 0.75²) = π × 5.05² × 1.25 = 31.878125π m².
   */
  it('cone roof: shell 40.416π m², roof 31.878125π m²', () => {
    const a = tankInsulationAreas(body(), 50);
    close(a.shellM2, 40.416 * PI);
    close(a.roofM2, 31.878125 * PI);
    expect(a.diagnostics).toEqual([]);
  });

  /**
   * Dome: Rr 5000, t_ins 100 → R' 5100; Rd 13 160 → Rd' 13 260 (5100 : 13 260 = 5 : 13, so √(Rd'² − R'²) = 12 240);
   * rise' = 13 260 − 12 240 = 1020; area 2π × 13.26 × 1.02 = 27.0504π m².
   */
  it('dome roof: the cap of radius Rd + t over R + t: 27.0504π m²', () => {
    const a = tankInsulationAreas(body({ roof: { type: 'dome', thickness: 8, domeRadius: 13160 } }), 100);
    close(a.roofM2, 27.0504 * PI);
  });

  it('flat roof: π × 5.05² = 25.5025π m²; zero insulation gives the bare roof π × 5² = 25π', () => {
    const flat = body({ roof: { type: 'flat', thickness: 8 } });
    close(tankInsulationAreas(flat, 50).roofM2, 25.5025 * PI);
    close(tankInsulationAreas(flat, 0).roofM2, 25 * PI);
  });

  it('a cone without a slope: no roof area, warning insulation.tank-roof-unsupported', () => {
    const a = tankInsulationAreas(body({ roof: { type: 'cone-self', thickness: 8 } }), 50);
    expect(a.roofM2).toBeUndefined();
    close(a.shellM2, 40.416 * PI);
    expect(a.diagnostics).toMatchObject([{ severity: 'warning', code: 'insulation.tank-roof-unsupported' }]);
  });
});

describe('tank insulation through evaluateEquipment', () => {
  const ins = (r: ReturnType<typeof run>) => r.lines.find((l) => l.id === `${L1}:insulation`)!;

  it('no selection → shell and roof: (40.416π + 31.878125π) m² × (0.05 × 100 + 5) = 722.94125π kg', () => {
    const r = run(tank({ insulation: [layer()] }));
    close(ins(r).finishedKg, 722.94125 * PI);
    const p = r.primitives!.find((x) => x.id === `${L1}:insulation:insulation`)!;
    expect(p.basis).toContain('shell');
    expect(p.basis).toContain('roof');
  });

  it("tankSurfaces ['shell'] → 40.416π × 10 = 404.16π kg; ['roof'] → 318.78125π kg", () => {
    close(ins(run(tank({ insulation: [layer({ tankSurfaces: ['shell'] })] }))).finishedKg, 404.16 * PI);
    close(ins(run(tank({ insulation: [layer({ tankSurfaces: ['roof'] })] }))).finishedKg, 318.78125 * PI);
  });

  it('extraPct 0.1: 722.94125π × 1.1 = 795.235375π kg', () => {
    close(ins(run(tank({ insulation: [layer({ extraPct: 0.1 })] }))).finishedKg, 795.235375 * PI);
  });

  it('element ids on a tank layer: one warning, the layer still covers its tank surfaces', () => {
    const r = run(tank({ insulation: [layer({ elementIds: [uid('ff')], tankSurfaces: ['shell'] })] }));
    close(ins(r).finishedKg, 404.16 * PI);
    const ds = r.diagnostics.filter((d) => d.code === 'insulation.element-unknown');
    expect(ds).toMatchObject([{ severity: 'warning', sourceId: L1, path: 'insulation.0.elementIds' }]);
  });

  it('a cone roof without a slope: the shell still counts, the warning is on the layer', () => {
    const r = run(tank({ body: body({ roof: { type: 'cone-self', thickness: 8 } }), insulation: [layer()] }));
    close(ins(r).finishedKg, 404.16 * PI);
    expect(r.diagnostics.find((d) => d.code === 'insulation.tank-roof-unsupported')).toMatchObject({
      sourceId: L1,
      path: 'insulation.0.tankSurfaces',
    });
  });

  it('tankSurfaces is optional and parses as a list of shell/roof', () => {
    expect(InsulationLayerSchema.safeParse(layer()).success).toBe(true);
    expect(InsulationLayerSchema.safeParse(layer({ tankSurfaces: ['shell', 'roof'] })).success).toBe(true);
    expect(InsulationLayerSchema.safeParse({ ...layer(), tankSurfaces: ['bottom'] }).success).toBe(false);
  });
});

describe('tankInsulationThickness: what platforms and the stairway clear', () => {
  it('Σ the layers covering the shell: a roof-only layer does not count, element ids do not matter', () => {
    const eq = tank({
      insulation: [
        layer({ thickness: 50 }),
        layer({ id: uid('b2'), thickness: 30, tankSurfaces: ['roof'] }),
        layer({ id: uid('b3'), thickness: 20, elementIds: [uid('ff')], tankSurfaces: ['shell'] }),
      ],
    });
    expect(tankInsulationThickness(eq)).toBe(70);
  });
});

describe('heating coils and dip pipes on a tank (piping list)', () => {
  /**
   * Floor heating coil NPS 6 SCH 40, Dm 8000, pitch 200, 2 turns, at 300: L = 2 × √((π × 8000)² + 200²) mm;
   * mass = L(m) × 7.065π kg. Bore material volume = L × π/4 × (100² − 80²) = L × 900π mm³.
   */
  const L = 2 * Math.sqrt((PI * 8000) ** 2 + 200 ** 2);
  const coil: PipingItem = {
    id: P1,
    kind: 'coil',
    location: 'internal',
    shopFitted: false,
    nps: 6,
    schedule: '40',
    meanDiameter: 8000,
    pitch: 200,
    turns: 2,
    elevation: 300,
  };

  it('the coil weighs L × 7.065π and is flagged as installed for the test', () => {
    const r = run(tank({ piping: [coil] }));
    const l = r.lines.find((x) => x.id === `${P1}:coil`)!;
    close(l.finishedKg, (L / 1000) * 7.065 * PI);
    expect(l.flags.installedDuringTest).toBe(true);
  });

  it('the internal coil displaces site test water: L × 900π mm³ × 1000 kg/m³ less', () => {
    const water = (r: ReturnType<typeof run>) =>
      r.lines.find((x) => x.id === `${EQ}:test-water:site`)!.finishedKg;
    close(water(run(tank())) - water(run(tank({ piping: [coil] }))), L * 900 * PI * 1e-9 * 1000, 1e-6);
  });

  it('an element id on a tank coil is a warning; no shell-missing, the coil still counts', () => {
    const r = run(tank({ piping: [{ ...coil, elementId: uid('ff') }] }));
    expect(r.lines.some((x) => x.id === `${P1}:coil`)).toBe(true);
    expect(r.diagnostics.find((d) => d.code === 'evaluate.element-unknown')).toMatchObject({
      severity: 'warning',
      path: 'piping.0.elementId',
    });
    expect(codes(r.diagnostics)).not.toContain('piping.shell-missing');
  });

  /** Dip pipe from a roof nozzle: NPS 6 SCH 40 run, 3500 mm, internal: 3.5 × 7.065π = 24.7275π kg. */
  it('a dip pipe is an internal pipe run: 24.7275π kg, installed for the test', () => {
    const dip: PipingItem = {
      id: uid('c2'),
      kind: 'run',
      label: 'Dip pipe N3',
      location: 'internal',
      shopFitted: false,
      nps: 6,
      schedule: '40',
      length: 3500,
    };
    const l = run(tank({ piping: [dip] })).lines.find((x) => x.id === `${uid('c2')}:piping`)!;
    close(l.finishedKg, 24.7275 * PI);
    expect(l.flags.installedDuringTest).toBe(true);
  });
});
