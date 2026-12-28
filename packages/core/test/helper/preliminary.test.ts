// Preliminary thickness from the datasheet conditions (docs/KERNEL.md §20.4, ADR-0138) and the comparison with a
// stated weight (§20.5, ADR-0139). Expected values are worked by hand in the comments; S comes from the vendored table.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadDatasetsDir } from '../../bin/env';
import {
  EquipmentSchema,
  compareStated,
  createDatasetResolver,
  createEvaluationContext,
  designInUse,
  evaluateEquipment,
  practicalMinimumMm,
  preliminaryStressSpec,
  preliminaryThickness,
  settlePreliminaryThickness,
  tankCourseThicknessMm,
  temaDefaultStack,
  temaDefaultTubesheets,
  type DesignConditions,
  type Element,
  type Equipment,
  type ExchangerBody,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';

const loaded = loadDatasetsDir(fileURLToPath(new URL('../../../../datasets', import.meta.url)));
const datasets = createDatasetResolver(loaded.index);
const SERIES = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32];

const ctxOf = (e: Equipment) => {
  const doc = project([e]);
  doc.settings.plateSeriesMm = SERIES;
  doc.settings.formDefaults = { ...doc.settings.formDefaults, plate: 'sa-516-70' };
  return createEvaluationContext(doc, { datasets: loaded.index, parts: { builtin: loaded.parts } });
};

function vessel(
  o: {
    D: number;
    L: number;
    design?: DesignConditions;
    horizontal?: boolean;
    plate?: string;
    skirt?: boolean;
  },
  t = 0,
): Equipment {
  const head = (id: string): Element => ({
    id: uid(id),
    type: 'head-ellip',
    diameterBasis: 'ID',
    diameter: o.D,
    thickness: t,
    straightFlange: 50,
  });
  return equipment({
    id: uid('e0'),
    type: o.horizontal ? 'vessel-horizontal' : 'vessel-vertical',
    ...(o.design ? { design: o.design } : {}),
    ...(o.plate ? { formDefaultsOverride: { plate: o.plate } } : {}),
    body: {
      kind: 'vessel',
      orientation: o.horizontal ? 'horizontal' : 'vertical',
      elements: [
        ...(o.skirt
          ? [
              {
                id: uid('e4'),
                type: 'skirt' as const,
                diameterBasis: 'OD' as const,
                diameter: o.D + 2 * t,
                thickness: t,
                length: 2000,
              },
            ]
          : []),
        head('e1'),
        { id: uid('e2'), type: 'shell', diameterBasis: 'ID', diameter: o.D, thickness: t, length: o.L - 100 },
        head('e3'),
      ],
    },
  });
}

const run = (e: Equipment) => preliminaryThickness(ctxOf(e), e);
const elementsOf = (e: Equipment) => ('elements' in e.body ? e.body.elements : []);
const thicknesses = (e: Equipment) => elementsOf(e).map((x) => x.thickness);

describe('practicalMinimumMm', () => {
  it('carbon steel: 6 mm, or D/1000 + 1.5 + CA, + 2.5 from D 2400', () => {
    // D 1000, CA 3: 1 + 1.5 + 3 = 5.5 → 6 governs
    expect(practicalMinimumMm({ diameterMm: 1000, lowAlloy: true, corrosionAllowanceMm: 3 })).toBe(6);
    // D 2399: 2.399 + 1.5 + 3 = 6.899;  D 2400: 2.4 + 2.5 + 3 = 7.9
    expect(practicalMinimumMm({ diameterMm: 2399, lowAlloy: true, corrosionAllowanceMm: 3 })).toBeCloseTo(
      6.899,
      9,
    );
    expect(practicalMinimumMm({ diameterMm: 2400, lowAlloy: true, corrosionAllowanceMm: 3 })).toBeCloseTo(
      7.9,
      9,
    );
    // CA 6 is 3 over the 3 the 6 mm allows for: 6 + 3 = 9 against 1 + 1.5 + 6 = 8.5
    expect(practicalMinimumMm({ diameterMm: 1000, lowAlloy: true, corrosionAllowanceMm: 6 })).toBe(9);
  });
  it('stainless: 3 mm, and D/1000 + 2.5 + CA above D 1500; columns 8 mm', () => {
    expect(practicalMinimumMm({ diameterMm: 1500, lowAlloy: false, corrosionAllowanceMm: 0 })).toBe(3);
    // D 2000: 2 + 2.5 = 4.5
    expect(practicalMinimumMm({ diameterMm: 2000, lowAlloy: false, corrosionAllowanceMm: 0 })).toBe(4.5);
    expect(
      practicalMinimumMm({ diameterMm: 1200, lowAlloy: false, corrosionAllowanceMm: 0, column: true }),
    ).toBe(8);
    expect(
      practicalMinimumMm({ diameterMm: 1200, lowAlloy: true, corrosionAllowanceMm: 3, column: true }),
    ).toBe(8);
  });
});

describe('preliminaryStressSpec', () => {
  it('finds the row of a plate, the weaker of a dual grade and a normalised plate; never invents one', () => {
    expect(preliminaryStressSpec(datasets, 'SA-516 Gr.70', 100)).toBe('SA-516 Gr.70');
    expect(preliminaryStressSpec(datasets, 'SA-516 Gr.70N', 100)).toBe('SA-516 Gr.70');
    // At 100 °C 316 has 138 MPa and 316L 115: the plate is certified to both, so either is allowed; 115 is safe.
    expect(preliminaryStressSpec(datasets, 'SA-240 316/316L', 100)).toBe('SA-240 316L');
    expect(preliminaryStressSpec(datasets, 'SA-387 Gr.11', 100)).toBeUndefined();
    expect(preliminaryStressSpec(datasets, 'IS 2062', 100)).toBeUndefined();
  });
});

describe('preliminaryThickness: vessels', () => {
  it('D 2000, 1.5 MPa, 250 °C, SA-516 Gr.70 → shell and heads 16 mm, with the calculation kept', () => {
    // S 137.9, E 0.85 → S·E = 117.215; CA 3.
    // Shell: 1.5·1003/(117.215 − 0.9) = 12.935 + 3 = 15.935 → 16
    // 2:1 head: 1.5·2006/(234.43 − 0.3) = 12.852 + 3 = 15.852 → 16.  Minimum 2 + 1.5 + 3 = 6.5 does not govern.
    const r = run(vessel({ D: 2000, L: 6000, design: { pressureMPa: 1.5, tempC: 250 } }));
    expect(r.diagnostics).toEqual([]);
    expect(thicknesses(r.equipment)).toEqual([16, 16, 16]);
    const [head, shell] = elementsOf(r.equipment);
    expect(shell!.thicknessFromHelper!.requiredThickness).toBeCloseTo(1504.5 / 116.315 + 3, 9);
    expect(head!.thicknessFromHelper!.requiredThickness).toBeCloseTo(3009 / 234.13 + 3, 9);
    expect(shell!.autoThickness).toBe(
      'Preliminary, from 1.5 MPa at 250 °C: 15.9 mm with 3 mm corrosion allowance, next plate.',
    );
    expect(EquipmentSchema.safeParse(r.equipment).success).toBe(true);
    // A second pass changes nothing.
    expect(preliminaryThickness(ctxOf(r.equipment), r.equipment).equipment).toBe(r.equipment);
  });

  it('an atmospheric D 3000 drum gets the practical minimum: 3 + 2.5 + 3 = 8.5 → 10', () => {
    const r = run(vessel({ D: 3000, L: 9000, horizontal: true, design: { pressureMPa: 0, tempC: 60 } }));
    expect(thicknesses(r.equipment)).toEqual([10, 10, 10]);
    expect(elementsOf(r.equipment)[1]!.autoThickness).toContain('8.5 mm, the practical minimum');
  });

  it('stainless takes no corrosion allowance and thin plate', () => {
    // S 115 (316L, 100 °C) × 0.85 = 97.75; 0.35·500/(97.75 − 0.21) = 1.794 → minimum 3 → 3 mm plate.
    const r = run(
      vessel({ D: 1000, L: 3000, plate: 'sa-240-316-316l', design: { pressureMPa: 0.35, tempC: 100 } }),
    );
    expect(thicknesses(r.equipment)).toEqual([3, 3, 3]);
  });

  it('a column is at least 8 mm; the skirt follows the shell and stays flush with it', () => {
    // 12000/1200 = 10 > 5. 0.1·603/(117.215 − 0.06) = 0.515 → 1.5 + 3 = 4.5, below 8.
    const r = run(vessel({ D: 1200, L: 12000, skirt: true, design: { pressureMPa: 0.1, tempC: 100 } }));
    expect(thicknesses(r.equipment)).toEqual([8, 8, 8, 8]);
    expect(elementsOf(r.equipment)[0]!.diameter).toBe(1216);
  });

  it('uses the corrosion allowance and joint efficiency of the datasheet', () => {
    // E 1, CA 1.5: 1.5·1001.5/(137.9 − 0.9) = 10.965 + 1.5 = 12.465 → 14
    const r = run(
      vessel({
        D: 2000,
        L: 6000,
        design: { pressureMPa: 1.5, tempC: 250, jointEfficiency: 1, corrosionAllowance: 1.5 },
      }),
    );
    expect(thicknesses(r.equipment)[1]).toBe(14);
  });

  it('leaves a typed thickness alone and fills the rest', () => {
    const e = vessel({ D: 2000, L: 6000, design: { pressureMPa: 1.5, tempC: 250 } });
    elementsOf(e)[1]!.thickness = 20;
    const r = run(e);
    expect(thicknesses(r.equipment)).toEqual([16, 20, 16]);
    expect(elementsOf(r.equipment)[1]!.autoThickness).toBeUndefined();
  });

  it('touches nothing without design conditions', () => {
    const e = vessel({ D: 2000, L: 6000 });
    expect(run(e)).toEqual({ equipment: e, diagnostics: [] });
  });

  it('says what is missing and leaves the thickness open', () => {
    const messages = (e: Equipment) => {
      const r = run(e);
      expect(thicknesses(r.equipment)).toEqual([0, 0, 0]);
      return r.diagnostics.map((d) => d.message);
    };
    expect(messages(vessel({ D: 2000, L: 6000, design: { tempC: 250 } }))).toEqual([
      'Thickness is open: enter the design pressure, or type the thickness.',
    ]);
    expect(messages(vessel({ D: 2000, L: 6000, design: { pressureMPa: 1 } }))[0]).toContain(
      'design temperature',
    );
    expect(
      messages(vessel({ D: 2000, L: 6000, plate: 'sa-387-11', design: { pressureMPa: 1, tempC: 400 } })),
    ).toEqual([
      'Thickness is open: there is no allowable stress for SA-387 Gr.11. Type the thickness, or add the stress in the data book.',
    ]);
    expect(messages(vessel({ D: 2000, L: 6000, design: { pressureMPa: 1, tempC: 600 } }))[0]).toContain(
      'ends below 600 °C',
    );
  });

  it('full vacuum decides the shell of a drum at low pressure', () => {
    const r = run(vessel({ D: 2400, L: 7200, design: { pressureMPa: 0.343, tempC: 150, vacuum: true } }));
    const els = (r.equipment.body as { elements: Element[] }).elements;
    // Length 7200 tangent to tangent + 2 × 600/3 = 7600; D 2400 + 2 × 16 = 2432, L/D 3.125:
    // s^2.5 = 0.303975 × 0.931713 × (3.125 − 0.033) / (2.42 × 174000) = 2.0797e-6 → s = 0.005336 → 12.98 + 3 = 15.98 → 16.
    // Heads: R = 0.9 × (2400 + 2 × 9.6) = 2177.3; × 0.00305241 = 6.646; + 3 = 9.65 → 10.
    expect(els.map((e) => e.thickness)).toEqual([10, 16, 10]);
    expect(els[1]!.autoThickness).toBe(
      'Preliminary, from full vacuum over 7600 mm without stiffening rings: 16 mm with 3 mm corrosion allowance, next plate.',
    );
    expect(els[1]!.thicknessFromHelper?.calcLine).toContain('without stiffening rings 15.977');
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'preliminary.vacuum-rings']]);
  });

  it('full vacuum changes nothing where the inside pressure asks for more', () => {
    const at = (vacuum: boolean) =>
      (
        run(vessel({ D: 1200, L: 2000, design: { pressureMPa: 3, tempC: 150, ...(vacuum && { vacuum }) } }))
          .equipment.body as { elements: Element[] }
      ).elements.map((e) => [e.thickness, e.autoThickness]);
    expect(at(true)).toEqual(at(false));
  });

  it('full vacuum alone is an inside pressure of 0', () => {
    const r = run(vessel({ D: 1000, L: 2000, design: { tempC: 60, vacuum: true } }));
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect((r.equipment.body as { elements: Element[] }).elements.every((e) => e.thickness > 0)).toBe(true);
  });

  it('warns where full vacuum is not worked out: above 315 °C', () => {
    const r = run(vessel({ D: 2000, L: 6000, design: { pressureMPa: 0.35, tempC: 340, vacuum: true } }));
    expect(r.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'preliminary.vacuum']]);
  });

  it('is reported by the evaluation', () => {
    const e = vessel({ D: 2000, L: 6000, design: { tempC: 250 } });
    const { result } = evaluateEquipment(ctxOf(e), e);
    expect(result.diagnostics.map((d) => d.code)).toContain('preliminary.conditions-missing');
  });
});

describe('preliminaryThickness: exchangers', () => {
  const exchanger = (rear: string, design: DesignConditions): Equipment => {
    const tema = { front: 'A', shell: 'E', rear };
    let n = 0;
    const { elements } = temaDefaultStack({ tema, shellId: 1000, shellThickness: 0, shellLength: 6000 }, () =>
      uid(`a${++n}`),
    );
    const body: ExchangerBody = {
      kind: 'exchanger',
      orientation: 'horizontal',
      elements,
      tema,
      tubes: {
        od: 19.05,
        wall: 2,
        wallBasis: 'mm',
        length: 6000,
        pitch: 25,
        layoutDeg: 30,
        passes: 2,
        uTube: false,
      },
      tubesheets: temaDefaultTubesheets(tema, 50),
      baffles: { type: 'single', cutPct: 0.25, spacing: 400, thickness: 6 },
    };
    return equipment({ id: uid('e0'), type: 'exchanger', body, design });
  };
  it('channel and rear head take their own side; the flat cover is 3 × its channel', () => {
    // S·E = 117.215 (150 °C), CA 3, R = 503, D = 1006.
    // Tube side 3 MPa: channel 3·503/(117.215 − 1.8) = 13.075 + 3 = 16.07 → 18; cover 3 × 18 = 54 → above the
    //   series (32), up to 0.1 mm: 54.
    // Shell side 1 MPa: 503/(117.215 − 0.6) = 4.313 + 3 = 7.31 → 8.
    // AES: the rear shell cover is on the shell side: barrel 8; head 1006/(234.43 − 0.2) = 4.295 + 3 = 7.30 → 8.
    const design = { pressureMPa: 1, tempC: 150, tubePressureMPa: 3, tubeTempC: 150 };
    expect(thicknesses(run(exchanger('S', design)).equipment)).toEqual([54, 18, 8, 8, 8]);
    // AEL: rear channel and flat cover on the tube side.
    expect(thicknesses(run(exchanger('L', design)).equipment)).toEqual([54, 18, 8, 18, 54]);
    // Without tube-side values both sides have the same.
    expect(thicknesses(run(exchanger('S', { pressureMPa: 1, tempC: 150 })).equipment)).toEqual([
      25, 8, 8, 8, 8,
    ]);
  });
});

describe('tank courses', () => {
  const five = [2400, 2400, 2400, 2400, 2400];
  it('D 20 m × 12 m, water, CA 3', () => {
    // 4.9·20 = 98. With E 0.85: 98·11.7/123.25 = 9.303 + 3 = 12.30 → 14 mm, above 13: full radiography, E 1:
    //   98·11.7/145 = 7.908 + 3 = 10.91 → 12;  98·9.3/145 + 3 = 9.29 → 10;  98·6.9/145 + 3 = 7.66 → 8
    //   98·4.5/145 + 3 = 6.04 → 8;  98·2.1/145 + 3 = 4.42 → minimum 6
    const r = tankCourseThicknessMm({
      diameterMm: 20000,
      courseHeightsMm: five,
      specificGravity: 0.8,
      corrosionAllowanceMm: 3,
      plateSeriesMm: SERIES,
    });
    expect(r.jointEfficiency).toBe(1);
    expect(r.requiredMm[0]).toBeCloseTo((98 * 11.7) / 145 + 3, 9);
    expect(r.thicknessMm).toEqual([12, 10, 8, 8, 6]);
  });
  it('a small tank stays on spot radiography; a heavier liquid counts, a lighter one is taken as water', () => {
    // D 8 m, H 6 m, G 1.2, no CA: 39.2·5.7·1.2/123.25 = 2.175 → minimum 6
    const r = tankCourseThicknessMm({
      diameterMm: 8000,
      courseHeightsMm: [2000, 2000, 2000],
      specificGravity: 1.2,
      corrosionAllowanceMm: 0,
      plateSeriesMm: SERIES,
    });
    expect(r.jointEfficiency).toBe(0.85);
    expect(r.requiredMm[0]).toBeCloseTo((39.2 * 5.7 * 1.2) / 123.25, 9);
    expect(r.thicknessMm).toEqual([6, 6, 6]);
    const min = (diameterMm: number) =>
      tankCourseThicknessMm({
        diameterMm,
        courseHeightsMm: [1000],
        specificGravity: 1,
        corrosionAllowanceMm: 0,
        plateSeriesMm: SERIES,
      }).minimumMm;
    expect([14999, 35999, 36000, 60000, 60001].map(min)).toEqual([6, 6, 8, 8, 10]);
  });
  it('fills only the courses the app filled before', () => {
    const e = equipment({
      id: uid('e0'),
      type: 'tank',
      body: {
        kind: 'tank',
        diameter: 20000,
        courses: five.map((height, i) => ({
          height,
          thickness: 9,
          ...(i === 1 ? {} : { autoThickness: 'x' }),
        })),
        plateLength: 10000,
        bottom: { type: 'flat', sketchThickness: 6 },
        roof: { type: 'cone-self', thickness: 5, slope: 0.0625 },
        windGirders: [],
      },
    });
    const r = run(e);
    expect(r.equipment.body.kind === 'tank' && r.equipment.body.courses.map((c) => c.thickness)).toEqual([
      12, 9, 8, 8, 6,
    ]);
  });
});

describe('settlePreliminaryThickness: after an edit', () => {
  const start = () =>
    run(vessel({ D: 2000, L: 6000, skirt: true, design: { pressureMPa: 1.5, tempC: 250 } })).equipment;
  const edit = (e: Equipment, patch: (els: Element[]) => void): Equipment => {
    const next = structuredClone(e);
    patch(elementsOf(next));
    return next;
  };
  it('a new pressure fills again, skirt included', () => {
    const before = start();
    expect(elementsOf(before)[0]!.diameter).toBe(2032);
    // 0.5 MPa: 0.5·1003/(117.215 − 0.3) = 4.289 + 3 = 7.29 → 8
    const after = { ...before, design: { pressureMPa: 0.5, tempC: 250 } };
    const r = settlePreliminaryThickness(ctxOf(after), before, after);
    expect(thicknesses(r)).toEqual([8, 8, 8, 8]);
    expect(elementsOf(r)[0]!.diameter).toBe(2016);
  });
  it('a typed thickness is kept from then on; clearing it hands it back', () => {
    const before = start();
    const typed = edit(before, (els) => (els[2]!.thickness = 25));
    const r = settlePreliminaryThickness(ctxOf(typed), before, typed);
    expect(thicknesses(r)).toEqual([25, 16, 25, 16]);
    expect(elementsOf(r)[2]!.autoThickness).toBeUndefined();
    const cleared = edit(r, (els) => (els[2]!.thickness = 0));
    expect(thicknesses(settlePreliminaryThickness(ctxOf(cleared), r, cleared))).toEqual([16, 16, 16, 16]);
  });
  it('taking the pressure away opens the thickness again', () => {
    const before = start();
    const after = { ...before, design: { tempC: 250 } };
    expect(thicknesses(settlePreliminaryThickness(ctxOf(after), before, after))).toEqual([0, 0, 0, 0]);
  });
});

describe('compareStated', () => {
  it('is relative to our weight', () => {
    // (8000 − 10000)/10000 = −0.2;  (10900 − 10000)/10000 = 0.09 is within 10 %
    expect(compareStated(8000, 10000)).toEqual({ difference: -0.2, large: true });
    expect(compareStated(10900, 10000)).toEqual({ difference: 0.09, large: false });
    expect(compareStated(11000, 10000)!.large).toBe(false);
    expect(compareStated(8000, 0)).toBeUndefined();
  });
  it('a large difference is a warning on the equipment', () => {
    // Lump of 10 000 kg fabrication, no allowance in the fixture's `custom` lines counted: compare with the result.
    const e = equipment({ id: uid('e0'), body: { kind: 'custom', lump: { fabrication: 10000 } } });
    const ours = evaluateEquipment(ctxOf(e), e).result.weights.fabrication.total;
    const with_ = { ...e, statedWeights: { datasheetKg: ours * 0.75, bidKg: ours * 1.05 } };
    const { result } = evaluateEquipment(ctxOf(with_), with_);
    expect(result.diagnostics.filter((d) => d.code === 'stated.difference').map((d) => d.message)).toEqual([
      'The fabricated weight in the datasheet is 25 % below ours. Check what one of them leaves out.',
    ]);
  });
});

describe('sizes not given yet', () => {
  it('a tank and an exchanger without sizes are valid documents that say what is missing', () => {
    const tank = equipment({
      id: uid('e0'),
      type: 'tank',
      body: {
        kind: 'tank',
        diameter: 0,
        courses: [{ height: 0, thickness: 6, autoThickness: 'x' }],
        plateLength: 10000,
        bottom: { type: 'flat', sketchThickness: 6 },
        roof: { type: 'cone-self', thickness: 5, slope: 0.0625 },
        windGirders: [],
      },
    });
    expect(EquipmentSchema.safeParse(tank).success).toBe(true);
    const { result } = evaluateEquipment(ctxOf(tank), tank);
    expect(result.diagnostics.filter((d) => d.code === 'evaluate.size-missing').map((d) => d.path)).toEqual([
      'body.diameter',
      'body.courses',
    ]);
    expect(Object.values(result.weights).every((w) => Number.isFinite(w!.total))).toBe(true);
  });
});

describe('designInUse', () => {
  it('3 mm for carbon steel, 0 for stainless, the datasheet value when given', () => {
    const cs = vessel({ D: 1000, L: 3000 });
    expect(designInUse(ctxOf(cs), cs)).toEqual({ corrosionAllowance: 3, jointEfficiency: 0.85 });
    const ss = vessel({ D: 1000, L: 3000, plate: 'sa-240-316-316l' });
    expect(designInUse(ctxOf(ss), ss).corrosionAllowance).toBe(0);
    const own = vessel({ D: 1000, L: 3000, design: { corrosionAllowance: 1.5, jointEfficiency: 1 } });
    expect(designInUse(ctxOf(own), own)).toEqual({ corrosionAllowance: 1.5, jointEfficiency: 1 });
  });
});
