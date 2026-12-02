// Element-stack body builder (docs/KERNEL.md §16.6, ADR-0022): vessel and exchanger elements → pressure-part
// lines; heads from geometry/heads as solid `volume` primitives with their blank as the ordered volume; the
// whole-vessel liquid compartment from the stack. Expected values are derived by hand in the comments;
// carbon steel ρ 7850 kg/m³ (materials fixture), plate series 6, 8, 10, 12, 14, 16 (evaluate fixture).
import { describe, expect, it } from 'vitest';
import {
  EquipmentResultSchema,
  buildDatasetIndex,
  createEvaluationContext,
  bodyCompartment,
  elementStackBodyBuilder,
  evaluateEquipment,
  headGeometry,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
} from '../../src/index';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
};

const EQ = uid('e0');
const E1 = uid('e1');
const E2 = uid('e2');
const E3 = uid('e3');
const E4 = uid('e4');

function run(eq: Equipment, env: EvaluationEnvironment = ENV) {
  const ctx = createEvaluationContext(project([eq]), env);
  return evaluateEquipment(ctx, eq).result;
}

const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

function el(id: string, patch: Partial<Element> & Pick<Element, 'type'>): Element {
  return { id, diameterBasis: 'ID', diameter: 1000, thickness: 10, ...patch };
}

/**
 * Vertical vessel: hemi head – shell 1000 ID × 10 × 2000 – hemi head (no straight flanges).
 *
 * Shell (cylinder): Dm = 1000 + 10 = 1010; A = π × 1.010 × 2.000 = 2.02π m²; V = 2.02π × 0.010 = 0.0202π m³;
 *   m = 0.0202π × 7850 = 158.57π = 498.16 kg.
 * Hemi head: material between R 500 and R 510: V = 2π/3 × (0.510³ − 0.500³) = 2π/3 × 0.007651 m³
 *   = 0.0051006667π m³; m = × 7850 = 40.040233π = 125.79 kg. Mid area 2π × 0.505² = 0.51005π m².
 *   Blank (hemi): Db² = 4/π × A_mid × 1.1 = 4 × 0.51005 × 1.1 = 2.24422 m²; t = 10/0.9 = 11.1 → 12 (series);
 *   blank V = π/4 × 2.24422 × 0.012 = 0.0067326600π m³; ordered m = × 7850 = 52.851381π = 166.04 kg.
 * Inside volume: cylinder π × 0.5² × 2 = 0.5π; each hemi 2π/3 × 0.5³ = π/12; full = 0.5π + π/6 = 2π/3 m³.
 *   Levels from the bottom tangent line, −500 … 2500; at 0 → π/12; at 1000 → π/12 + 0.25π = π/3.
 */
function verticalHemi(): Equipment {
  return equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        el(E1, { type: 'head-hemi' }),
        el(E2, { type: 'shell', length: 2000 }),
        el(E3, { type: 'head-hemi' }),
      ],
    },
    hydrotest: { shopFill: 'full', siteFill: 'level', levelMm: 1000 },
    liquids: [{ levelMm: 0, density: 1000 }],
  });
}

describe('element-stack body builder: vertical vessel with hemispherical heads', () => {
  const result = run(verticalHemi());

  it('one line per element, in stack order, category pressure, before liquids and test water', () => {
    expect(result.lines.map((l) => l.id)).toEqual([
      `${E1}:element`,
      `${E2}:element`,
      `${E3}:element`,
      `${EQ}:liquid:0`,
      `${EQ}:test-water:shop`,
      `${EQ}:test-water:site`,
    ]);
    const [h1, s, h2] = result.lines;
    for (const l of [h1!, s!, h2!]) {
      expect(l.category).toBe('pressure');
      expect(l.source).toBe('elements');
    }
    expect(s!.sourceId).toBe(E2);
    expect(h1!.label).toBe('Hemispherical head (element 1)');
    expect(s!.label).toBe('Shell (element 2)');
  });

  it('shell: π × 1.010 × 2.000 × 0.010 × 7850 = 158.57π kg', () => {
    const s = result.lines[1]!;
    close(s.finishedKg, 158.57 * PI);
    close(s.areaM2, 2.02 * PI);
    close(s.volumeM3, 0.0202 * PI);
    expect(s.orderedKg).toBeUndefined();
  });

  it('hemi head: 2π/3 × (0.510³ − 0.500³) × 7850 = 40.040233π kg; ordered blank 52.851381π kg', () => {
    const h = result.lines[0]!;
    close(h.finishedKg, (2 / 3) * 0.007651 * 7850 * PI);
    close(h.volumeM3, (2 / 3) * 0.007651 * PI);
    close(h.areaM2, 0.51005 * PI);
    close(h.orderedKg, 0.25 * 2.24422 * 0.012 * 7850 * PI);
    expect(h.basis).toMatch(/^hemispherical head ID 1000 × t 10 mm/);
    expect(h.basis).toContain('SA-516 Gr.70');
    expect(h.basis).toContain('ordered');
  });

  it('per-primitive results carry the plate material and the ordered mass for the MTO', () => {
    const p = result.primitives!.find((x) => x.lineId === `${E1}:element`)!;
    expect(p.kind).toBe('volume');
    expect(p.material).toEqual({
      specId: 'sa-516-70',
      specName: 'SA-516 Gr.70',
      familyId: 'cs',
      form: 'plate',
    });
    close(p.orderedKg, 0.25 * 2.24422 * 0.012 * 7850 * PI);
    close(p.solidVolumeM3, (2 / 3) * 0.007651 * PI);
  });

  it('liquid at level 0 (bottom tangent line) fills the bottom head: π/12 m³ × 1000 = 261.80 kg', () => {
    const l = result.lines.find((x) => x.id === `${EQ}:liquid:0`)!;
    close(l.volumeM3, PI / 12);
    close(l.finishedKg, (1000 * PI) / 12);
  });

  it('shop test full: 2π/3 m³ × 1000 = 2094.4 kg; site test to 1000 mm: π/3 × 1000 = 1047.2 kg', () => {
    close(result.lines.find((x) => x.id === `${EQ}:test-water:shop`)!.finishedKg, (2000 * PI) / 3);
    close(result.lines.find((x) => x.id === `${EQ}:test-water:site`)!.finishedKg, (1000 * PI) / 3);
  });

  it('fabrication = Σ elements = 158.57π + 2 × 40.040233π kg; no builder-missing for the elements', () => {
    close(result.weights.fabrication.modelled, (158.57 + 2 * (2 / 3) * 0.007651 * 7850) * PI);
    expect(codes(result.diagnostics)).not.toContain('evaluate.builder-missing');
    expect(codes(result.diagnostics)).not.toContain('evaluate.volume-missing');
  });

  it('the result validates against EquipmentResultSchema (orderedKg on primitives is optional)', () => {
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
  });
});

/**
 * Horizontal drum: 2:1 head (sf 50) – shell 2000 ID × 12 × 5900 – 2:1 head (sf 50), 14 mm heads.
 * Shell: Dm 2012; m = π × 2.012 × 5.900 × 0.012 × 7850 = π × 1118.230 = 3513.03 kg.
 * Inside volume: cylinder π × 1² × (5.9 + 2 × 0.05) = 6π; each 2:1 dish π × D³/24 = π × 8/24 = π/3;
 *   full = 6π + 2π/3 = 20π/3 m³ = 20.944 m³; at half level (1000) exactly half: 10π/3.
 * Head mass and blank come from geometry/heads (hand-checked in heads.test.ts); here they must equal it.
 */
describe('element-stack body builder: horizontal drum with 2:1 heads', () => {
  const head = (id: string): Element =>
    el(id, { type: 'head-ellip', diameter: 2000, thickness: 14, straightFlange: 50 });
  const eq = equipment({
    id: EQ,
    type: 'vessel-horizontal',
    body: {
      kind: 'vessel',
      orientation: 'horizontal',
      elements: [head(E1), el(E2, { type: 'shell', diameter: 2000, thickness: 12, length: 5900 }), head(E3)],
    },
    liquids: [{ levelPct: 0.5, density: 1000 }],
  });
  const result = run(eq);

  it('shell: π × 2.012 × 5.900 × 0.012 × 7850 = 1118.230π kg', () => {
    close(result.lines[1]!.finishedKg, 2.012 * 5.9 * 0.012 * 7850 * PI);
  });

  it('heads: solid volume and blank from headGeometry (ordered t 14/0.9 = 15.6 → 16)', () => {
    const g = headGeometry(
      { type: 'head-ellip', diameter: 2000, thickness: 14, straightFlange: 50 },
      { plateSeriesMm: settings().plateSeriesMm },
    );
    expect(g.orderedThicknessMm).toBe(16);
    for (const l of [result.lines[0]!, result.lines[2]!]) {
      close(l.finishedKg, g.solidVolumeM3 * 7850);
      close(l.orderedKg, g.blankSolidVolumeM3 * 7850);
      close(l.areaM2, g.dish.areaMidM2 + g.straightFlange.areaMidM2);
    }
  });

  it('liquid at 50 % of 0 … 2000 = 1000 mm: half of 20π/3 = 10π/3 m³ × 1000 kg/m³', () => {
    const l = result.lines.find((x) => x.id === `${EQ}:liquid:0`)!;
    close(l.volumeM3, (10 * PI) / 3);
    close(l.finishedKg, (10000 * PI) / 3);
  });

  it('test water full: 20π/3 m³ × 1000 = 20 944 kg', () => {
    close(result.lines.find((x) => x.id === `${EQ}:test-water:site`)!.finishedKg, (20000 * PI) / 3);
  });
});

describe('element-stack body builder: other element types', () => {
  it('cone 1000/600 ID × 10, h 400: s = √(400² + 200²) = 447.214; Dm = 800 + 10 = 810; m = π × 0.810 × 0.447214 × 0.010 × 7850', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [el(E1, { type: 'cone', diameter: 1000, diameter2: 600, length: 400 })],
      },
    });
    const r = run(eq);
    close(r.lines[0]!.finishedKg, 0.81 * Math.sqrt(0.2) * 0.01 * 7850 * PI);
    expect(r.lines[0]!.category).toBe('pressure');
  });

  it('skirt below a vertical vessel is a support line and stays out of the liquid volume', () => {
    // skirt 1020 ID × 10 × 1500: Dm 1030; m = π × 1.030 × 1.5 × 0.010 × 7850 = 121.2825π kg
    const base = verticalHemi();
    const body = base.body as Extract<Equipment['body'], { kind: 'vessel' }>;
    const eq = {
      ...base,
      body: {
        ...body,
        elements: [el(E4, { type: 'skirt', diameter: 1020, length: 1500 }), ...body.elements],
      },
    };
    const r = run(eq);
    const skirt = r.lines.find((l) => l.id === `${E4}:element`)!;
    expect(skirt.category).toBe('support');
    close(skirt.finishedKg, 121.2825 * PI);
    // test water unchanged: 2π/3 m³ × 1000
    close(r.lines.find((x) => x.id === `${EQ}:test-water:shop`)!.finishedKg, (2000 * PI) / 3);
  });

  it('a conical skirt uses diameter2 as the small end', () => {
    // 1200/1000 ID × 10, h 1000: s = √(1000² + 100²) = 1004.988; Dm = 1100 + 10 = 1110
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [el(E1, { type: 'skirt', diameter: 1200, diameter2: 1000, length: 1000 })],
      },
    });
    close(run(eq).lines[0]!.finishedKg, 1.11 * Math.sqrt(1.01) * 0.01 * 7850 * PI);
  });

  it('spool is a cylinder; flat head is a plate π/4 × D² × t', () => {
    // spool 1000 ID × 10 × 300: π × 1.010 × 0.300 × 0.010 × 7850 = 23.7855π
    // flat head 1000 × 10: π/4 × 1.0² × 0.010 × 7850 = 19.625π
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [el(E1, { type: 'head-flat' }), el(E2, { type: 'spool', length: 300 })],
      },
    });
    const r = run(eq);
    close(r.lines[0]!.finishedKg, 19.625 * PI);
    close(r.lines[1]!.finishedKg, 23.7855 * PI);
  });

  it('sphere shell 1000 ID × 10: mean R 505, A = 4π × 0.505² = 1.0201π m²; m = 1.0201π × 0.010 × 7850', () => {
    const eq = equipment({
      id: EQ,
      type: 'sphere',
      body: { kind: 'vessel', orientation: 'vertical', elements: [el(E1, { type: 'sphere-shell' })] },
    });
    const r = run(eq);
    close(r.lines[0]!.finishedKg, 1.0201 * 0.01 * 7850 * PI);
    close(r.lines[0]!.areaM2, 1.0201 * PI);
  });

  it('a girth flange has no geometry rule: element.unsupported warning, no line', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: { kind: 'vessel', orientation: 'vertical', elements: [el(E1, { type: 'girth-flange' })] },
    });
    const r = run(eq);
    expect(r.lines.filter((l) => l.source === 'elements')).toEqual([]);
    const d = r.diagnostics.find((x) => x.code === 'element.unsupported')!;
    expect(d.severity).toBe('warning');
    expect(d.path).toBe('body.elements.0.type');
    expect(d.sourceId).toBe(E1);
  });

  it('element material: materialSpecId on the element; OD basis passes through', () => {
    // shell 1020 OD × 10 × 1000 in SA-240 316L (ρ 8000): Dm = 1020 − 10 = 1010; m = π × 1.010 × 1.0 × 0.010 × 8000
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [
          el(E1, {
            type: 'shell',
            diameterBasis: 'OD',
            diameter: 1020,
            length: 1000,
            materialSpecId: 'sa-240-316l',
          }),
        ],
      },
    });
    const r = run(eq);
    close(r.lines[0]!.finishedKg, 1.01 * 0.01 * 8000 * PI);
    expect(r.primitives![0]!.material!.specId).toBe('sa-240-316l');
  });
});

describe('element-stack body builder: compartments and problems', () => {
  it('a per-element liquid uses that element alone, level from its own bottom', () => {
    // shell 1000 ID × 2000: full π × 0.25 × 2 = 0.5π; 50 % → 0.25π m³ × 900 = 225π kg
    const base = verticalHemi();
    const eq = { ...base, liquids: [{ levelPct: 0.5, density: 900, elementId: E2 }] };
    const l = run(eq).lines.find((x) => x.id === `${EQ}:liquid:0`)!;
    close(l.finishedKg, 225 * PI);
  });

  it('a liquid on an unknown element or the tube side of a vessel has no compartment', () => {
    const base = verticalHemi();
    const r = run({
      ...base,
      liquids: [
        { levelPct: 0.5, density: 900, elementId: uid('ff') },
        { levelPct: 0.5, density: 900, side: 'tube' },
      ],
    });
    expect(codes(r.diagnostics).filter((c) => c === 'liquid.compartment-missing')).toHaveLength(2);
  });

  it('a head in the middle of the stack divides it (ADR-0099): info on that element, liquids and test water computed', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [
          el(E1, { type: 'shell', length: 1000 }),
          el(E2, { type: 'head-hemi' }),
          el(E3, { type: 'shell', length: 1000 }),
        ],
      },
      liquids: [{ levelMm: 1200, density: 1000 }],
      hydrotest: { shopFill: 'full', siteFill: 'full' },
    });
    const r = run(eq);
    expect(codes(r.diagnostics)).not.toContain('geometry.stack-invalid');
    expect(codes(r.diagnostics)).not.toContain('evaluate.volume-missing');
    const d = r.diagnostics.find((x) => x.code === 'geometry.stack-divider')!;
    expect(d).toMatchObject({ severity: 'info', sourceId: E2, path: 'body.elements.1' });
    expect(r.lines.filter((l) => l.source === 'elements')).toHaveLength(3); // the weights still count
    // Shell 0 … 1000 (ID 1000); hemi R 500: dish 1000 … 1500, metal to 1510; shell 1510 … 2510.
    // Level 1200: π·0.5²·1 = 0.25π + the hemi 200 above its tangent line = (2/3)π·0.5³ − cap(0.3),
    //   cap(z) = πz²(3R − z)/3 = π × 0.09 × 1.2/3 = 0.036π → 0.0833333π − 0.036π = 0.0473333π;
    //   total 0.2973333π m³ × 1000 = 297.3333π kg
    close(r.lines.find((l) => l.id === `${EQ}:liquid:0`)!.finishedKg, 297.333333333 * PI);
    // Full: 0.25π + 0.0833333π + 0.25π = 0.5833333π m³ × 1000 = 583.3333π kg
    close(r.lines.find((l) => l.id === `${EQ}:test-water:shop`)!.finishedKg, 583.333333333 * PI);
  });

  it('a horizontal vessel with a concentric cone gets liquids and test water (ADR-0099)', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-horizontal',
      body: {
        kind: 'vessel',
        orientation: 'horizontal',
        elements: [
          el(E1, { type: 'shell', length: 1000 }),
          el(E2, { type: 'cone', diameter2: 600, length: 400 }),
          el(E3, { type: 'shell', diameter: 600, length: 500 }),
        ],
      },
      liquids: [{ levelPct: 0.5, density: 1000 }],
      hydrotest: { shopFill: 'full', siteFill: 'full' },
    });
    const r = run(eq);
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    // full = π·0.25·1 + π·0.4·(0.25 + 0.15 + 0.09)/3 + π·0.09·0.5 = (0.25 + 0.0653333 + 0.045)π = 0.3603333π m³
    close(r.lines.find((l) => l.id === `${EQ}:test-water:shop`)!.finishedKg, 360.333333333 * PI);
    // 50 % = level 500, the common axis: every element half full → 180.1666667π kg
    close(r.lines.find((l) => l.id === `${EQ}:liquid:0`)!.finishedKg, 180.166666667 * PI);
  });

  it('a shell without a length: the cylinder reports geometry.param-missing and weighs 0', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: { kind: 'vessel', orientation: 'vertical', elements: [el(E1, { type: 'shell' })] },
    });
    const r = run(eq);
    expect(r.lines[0]!.finishedKg).toBe(0);
    expect(r.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'geometry.param-missing',
        path: 'params.L',
        sourceId: `${E1}:element:shell`,
      }),
    );
  });

  it('an invalid head (OD ≤ 2t) is reported on the element and weighs 0', () => {
    const eq = equipment({
      id: EQ,
      type: 'vessel-vertical',
      body: {
        kind: 'vessel',
        orientation: 'vertical',
        elements: [el(E1, { type: 'head-ellip', diameterBasis: 'OD', diameter: 20 })],
      },
    });
    const r = run(eq);
    expect(r.lines[0]!.finishedKg).toBe(0);
    const d = r.diagnostics.find((x) => x.code === 'geometry.invalid')!;
    expect(d.sourceId).toBe(E1);
    expect(d.path!.startsWith('body.elements.0.')).toBe(true);
  });

  it('exchanger: elements are built, the bundle is not reported missing, sides instead of a vessel compartment', () => {
    const eq = equipment({
      id: EQ,
      type: 'exchanger',
      body: {
        kind: 'exchanger',
        orientation: 'horizontal',
        elements: [el(E1, { type: 'shell', length: 1000 })],
        tema: { front: 'B', shell: 'E', rear: 'U' },
        tubes: {
          od: 19.05,
          wall: 2.11,
          wallBasis: 'mm',
          length: 6000,
          pitch: 25.4,
          layoutDeg: 30,
          passes: 2,
          uTube: true,
        },
        tubesheets: [],
        baffles: { type: 'single', thickness: 6 },
      },
    });
    const r = run(eq);
    expect(r.lines[0]!.id).toBe(`${E1}:element`);
    expect(codes(r.diagnostics)).not.toContain('evaluate.builder-missing');
    // KERNEL §6.6: the shell is the shell side (test water per side); no tube count here (no OTL dataset), so
    // the tube side has no volume and its test water is an error.
    expect(codes(r.diagnostics)).not.toContain('evaluate.volume-missing');
    expect(r.lines.map((l) => l.id)).toContain(`${EQ}:test-water:site:shell`);
    expect(r.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'liquid.compartment-missing', path: 'hydrotest.siteFill' }),
    );
  });

  it('custom bodies still give their lump lines; tank bodies are still reported missing', () => {
    const custom = run(equipment({ id: EQ, body: { kind: 'custom', lump: { fabrication: 1000 } } }));
    expect(custom.lines.map((l) => l.id)).toEqual([`${EQ}:lump:fabrication`]);
    const ctx = { equipment: equipment({ id: EQ }), settings: settings() } as Parameters<
      typeof elementStackBodyBuilder
    >[0];
    expect(elementStackBodyBuilder(ctx).items).toHaveLength(0);
  });

  it('is deterministic', () => {
    expect(run(verticalHemi())).toEqual(run(verticalHemi()));
  });
});

/**
 * Head blank factors from the `heads.blank` dataset (ADR-0026, KERNEL §2). A synthetic row, NOT catalogue data:
 * head-ellip ellipFactor 1.3, thinning 0.2, extra 20 mm. 2:1 head ID 2000 × t 12, sf 50:
 *   Db = 1.3 × 2000 + 2 × 50 + 20 = 2720 mm; ordered t = 12 / (1 − 0.2) = 15 → 16 (series);
 *   blank V = π/4 × 2.720² × 0.016 = π × 0.0295936 m³; ordered m = × 7850 = 232.31976π kg.
 * Without the dataset (KERNEL §2 defaults 1.24, 0.10, 0): Db = 1.24 × 2000 + 100 = 2580; t = 12/0.9 = 13.3 → 14;
 *   blank V = π/4 × 2.580² × 0.014 = π × 0.0232974 m³; ordered m = × 7850 = 182.88459π kg.
 * The finished head mass does not depend on the blank factors.
 */
describe('element-stack body builder: head blank factors from heads.blank', () => {
  const HEADS = {
    name: 'heads.blank',
    version: '7.0.0',
    kind: 'preset',
    source: 'synthetic heads fixture',
    units: { length: 'mm' },
    columns: ['type', 'thinningPct', 'ellipFactor', 'toriDivisor', 'toriKnuckleFactor', 'extraMm'],
    rows: [['head-ellip', 0.2, 1.3, null, null, 20]],
  };
  const eq = equipment({
    id: EQ,
    type: 'vessel-horizontal',
    body: {
      kind: 'vessel',
      orientation: 'horizontal',
      elements: [
        el(E1, { type: 'head-ellip', diameter: 2000, thickness: 12, straightFlange: 50 }),
        el(E2, { type: 'shell', diameter: 2000, thickness: 12, length: 1000 }),
      ],
    },
  });
  const withData = (() => {
    const ctx = createEvaluationContext(project([eq]), {
      ...ENV,
      datasets: buildDatasetIndex([HEADS]).index,
    });
    return evaluateEquipment(ctx, eq);
  })();
  const without = run(eq);

  it('the dataset row sets the blank: ordered 0.0295936π m³ × 7850 = 232.31976π kg', () => {
    const h = withData.result.lines[0]!;
    close(h.orderedKg, 0.0295936 * 7850 * PI);
    expect(h.basis).toContain('blank Ø2,720 × t 16');
    expect(h.provenance.some((p) => p.source === 'heads.blank' && p.rowId === 'HEAD-ELLIP')).toBe(true);
    expect(withData.resolved.datasetRows).toHaveProperty(['heads.blank|HEAD-ELLIP']);
  });

  it('without heads.blank the KERNEL §2 defaults apply: 0.0232974π m³ × 7850 = 182.88459π kg, no diagnostic', () => {
    const h = without.lines[0]!;
    close(h.orderedKg, 0.0232974 * 7850 * PI);
    expect(h.basis).toContain('blank Ø2,580 × t 14');
    expect(codes(without.diagnostics)).not.toContain('dataset.not-loaded');
  });

  it('the finished head mass is the same either way', () => {
    close(withData.result.lines[0]!.finishedKg, without.lines[0]!.finishedKg);
  });
});

describe('bodyCompartment (UI-facing compartment of a vessel body, M3.6)', () => {
  const cyl = (orientation: 'vertical' | 'horizontal', elements: Element[]): Equipment =>
    equipment({
      id: EQ,
      type: orientation === 'vertical' ? 'vessel-vertical' : 'vessel-horizontal',
      body: { kind: 'vessel', orientation, elements },
    });

  it('a horizontal 1000 ID × 2000 cylinder: full π/4·1²·2 m³, level range 0…1000, half level = half volume', () => {
    // V = π/4 · D² · L = π/4 · 1² · 2 = π/2 = 1.5707963 m³; the segment at the mid height is exactly half.
    const c = bodyCompartment(cyl('horizontal', [el(E1, { type: 'shell', length: 2000 })]), settings());
    close(c?.fullVolumeM3, PI / 2);
    expect(c?.levelRangeMm).toEqual({ min: 0, max: 1000 });
    close(c?.volumeAtLevelM3(500), PI / 4);
  });

  it('one element alone, by id; an unknown id, a tube side and a body without volume model have none', () => {
    const eq = cyl('vertical', [
      el(E1, { type: 'shell', length: 2000 }),
      el(E2, { type: 'shell', length: 1000 }),
    ]);
    // Element E2 alone: π/4 · 1² · 1 = 0.7853982 m³ over levels 0…1000 from its own bottom.
    const c = bodyCompartment(eq, settings(), { elementId: E2 });
    close(c?.fullVolumeM3, PI / 4);
    expect(c?.levelRangeMm).toEqual({ min: 0, max: 1000 });
    expect(bodyCompartment(eq, settings(), { elementId: uid('nope') })).toBeUndefined();
    expect(bodyCompartment(eq, settings(), { side: 'tube' })).toBeUndefined();
    expect(
      bodyCompartment(equipment({ id: EQ, type: 'custom', body: { kind: 'custom', lump: {} } }), settings()),
    ).toBeUndefined();
  });
});
