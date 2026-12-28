// The evaluation pipeline (docs/KERNEL.md §16, ARCHITECTURE §3): settings → materials → builders → parts →
// primitives → buckets/liquids → allowance → diagnostics. Expected values are derived by hand in the comments;
// densities are the materials fixture's (carbon steel 7850 kg/m³), allowance the KERNEL §9 defaults
// (preliminary 0.10, detailed 0.04, liquid/test-water 0).
import { describe, expect, it } from 'vitest';
import {
  BUILDER_SECTIONS,
  DEFAULT_BUILDERS,
  EquipmentResultSchema,
  ProjectDocSchema,
  bodyBindings,
  buildDatasetIndex,
  customBodyBuilder,
  createEvaluationContext,
  elementBindings,
  evaluateEquipment,
  evaluateProject,
  resolveSettings,
  type Builder,
  type Builders,
  type Compartment,
  type Equipment,
  type EvaluationEnvironment,
  type Part,
} from '../../src/index';
import { PIPE } from '../datasets/fixtures';
import { equipment, drumBody, project, settings, uid, SUBCAT_A, SUBCAT_B } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { PACK, SADDLE } from '../fixtures/parts';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** A 1000 × 1000 × 10 plate: A = 1 m², V = 0.01 m³, m = 0.01 × 7850 = 78.5 kg. */
const PLATE: Part = {
  id: 'test-plate',
  name: 'Test plate',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [{ name: 'w', unit: 'mm', default: 1000 }],
  primitives: [{ id: 'p', kind: 'plate-rect', params: { w: 'w', h: 1000, t: 10 }, qty: 1 }],
  category: 'welded-internal',
  tags: [],
};

/** An item sized on the equipment's operating weight: m = 0.01 × W. */
const ANCHOR: Part = {
  id: 'test-anchor',
  name: 'Test anchor',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [{ name: 'W', unit: 'kg', default: 0, binding: 'equipment.operatingKg' }],
  primitives: [{ id: 'm', kind: 'fixed', params: { kg: '0.01*W' }, qty: 1 }],
  category: 'welded-external',
  tags: [],
};

/** A pipe from the dataset: NPS 6 SCH 40 × 1000 L (fixture row OD 100, wall 10). */
const SPOOL: Part = {
  id: 'test-spool',
  name: 'Test spool',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [],
  primitives: [{ id: 'pipe', kind: 'pipe', params: { nps: '6', schedule: '40', L: 1000 }, qty: 1 }],
  category: 'piping',
  tags: [],
};

/** A part that only removes material (a hole on its own): its line is negative. */
const HOLE_ONLY: Part = {
  id: 'test-hole',
  name: 'Test hole',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [],
  primitives: [{ id: 'h', kind: 'plate-circle', params: { d: 100, t: 10 }, qty: -1 }],
  category: 'welded-external',
  tags: [],
};

/** A part with an unknown material on its plate. */
const ODD_MATERIAL: Part = {
  ...PLATE,
  id: 'test-odd-material',
  primitives: [
    {
      id: 'p',
      kind: 'plate-rect',
      params: { w: 1000, h: 1000, t: 10 },
      qty: 1,
      materialSpecId: 'unobtainium',
    },
  ],
};

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  parts: { builtin: [SADDLE, PLATE, ANCHOR, SPOOL, HOLE_ONLY, ODD_MATERIAL] },
  packs: [PACK],
  datasets: buildDatasetIndex([PIPE]).index,
};

const EQ = uid('e0');

function run(eq: Equipment, env: EvaluationEnvironment = ENV, patch = {}) {
  const ctx = createEvaluationContext(project([eq], patch), env);
  return { ctx, ...evaluateEquipment(ctx, eq) };
}

const codes = (ds: readonly { code: string }[]) => ds.map((d) => d.code);

describe('fixtures', () => {
  it('the fixture project is a valid current-version document', () => {
    expect(ProjectDocSchema.safeParse(project([equipment({ id: EQ })])).success).toBe(true);
  });
});

describe('resolveSettings (equipment overrides over project settings)', () => {
  it('takes overridden fields from the equipment and rule-matrix rows one by one', () => {
    const s = settings();
    const eff = resolveSettings(s, {
      testWaterDensity: 1025,
      ruleMatrix: {
        support: { fabrication: false, empty: false, operating: true, shopHydro: false, siteHydro: false },
      },
    });
    expect(eff.testWaterDensity).toBe(1025);
    expect(eff.ruleMatrix.support.fabrication).toBe(false);
    expect(eff.ruleMatrix.pressure).toEqual(s.ruleMatrix.pressure);
    expect(eff.cutoutDeduction).toBe(true);
    // The project settings are untouched.
    expect(s.testWaterDensity).toBe(1000);
    expect(s.ruleMatrix.support.fabrication).toBe(true);
  });

  it('returns a copy equal to the project settings without an override', () => {
    const s = settings();
    const eff = resolveSettings(s, undefined);
    expect(eff).toEqual(s);
    expect(eff).not.toBe(s);
  });
});

describe('bodyBindings / elementBindings (values parts bind to)', () => {
  it('shell.* from the first shell element, ID basis: OD = 2000 + 2·12 = 2024', () => {
    // No heads: the length is that of the one shell.
    expect(bodyBindings(drumBody())).toEqual({
      'shell.ID': 2000,
      'shell.OD': 2024,
      'shell.t': 12,
      'body.length': 6000,
    });
  });

  it('OD basis: ID = 2024 − 2·12 = 2000', () => {
    const body = drumBody();
    if (body.kind !== 'vessel') throw new Error('fixture');
    body.elements[0] = { ...body.elements[0]!, diameterBasis: 'OD', diameter: 2024 };
    expect(bodyBindings(body)).toMatchObject({ 'shell.ID': 2000, 'shell.OD': 2024, 'shell.t': 12 });
    expect(elementBindings(body, uid('e1'))).toEqual({
      'element.ID': 2000,
      'element.OD': 2024,
      'element.t': 12,
    });
  });

  it('tank: ID = diameter 20000, t = first course 10, OD = 20000 + 2·10 = 20020', () => {
    expect(
      bodyBindings({
        kind: 'tank',
        diameter: 20000,
        courses: [
          { height: 2000, thickness: 10 },
          { height: 2000, thickness: 8 },
        ],
        plateLength: 8000,
        bottom: { type: 'flat', sketchThickness: 8 },
        roof: { type: 'cone-self', thickness: 6 },
        windGirders: [],
      }),
    ).toEqual({ 'shell.ID': 20000, 'shell.OD': 20020, 'shell.t': 10, 'body.length': 4000 });
  });

  it('nothing for a custom body or a vessel without a shell; unknown element → undefined', () => {
    expect(bodyBindings({ kind: 'custom', lump: {} })).toEqual({});
    expect(bodyBindings({ kind: 'vessel', orientation: 'vertical', elements: [] })).toEqual({});
    expect(elementBindings(drumBody(), uid('ff'))).toBeUndefined();
  });
});

describe('builders registry', () => {
  it('lists every section in pipeline order; the defaults cover every section', () => {
    expect(BUILDER_SECTIONS).toEqual([
      'body',
      'nozzles',
      'supports',
      'internals',
      'piping',
      'platforms',
      'insulation',
      'lining',
      'attachments',
    ]);
    expect(Object.keys(DEFAULT_BUILDERS).sort()).toEqual([
      'attachments',
      'body',
      'insulation',
      'internals',
      'lining',
      'nozzles',
      'piping',
      'platforms',
      'supports',
    ]);
  });
});

describe('evaluateEquipment: custom lump body', () => {
  // Lump weights are totals per bucket (PRD §11 "custom lump items"), so each becomes one `fixed` line that lands
  // only in its own bucket. Category `loose`; preliminary allowance 0.10.
  const eq = equipment({
    id: EQ,
    body: {
      kind: 'custom',
      lump: { fabrication: 5000, empty: 5500, operating: 9000, shopHydro: 12000, siteHydro: 12500 },
    },
  });

  it('one line per given bucket, each in that bucket only', () => {
    const { result } = run(eq);
    expect(result.lines.map((l) => l.id)).toEqual([
      `${EQ}:lump:fabrication`,
      `${EQ}:lump:empty`,
      `${EQ}:lump:operating`,
      `${EQ}:lump:shopHydro`,
      `${EQ}:lump:siteHydro`,
    ]);
    const op = result.lines[2]!;
    expect(op).toMatchObject({
      source: 'custom',
      sourceId: EQ,
      category: 'loose',
      finishedKg: 9000,
      allowancePct: 0.1,
    });
    expect(op.buckets).toEqual({
      fabrication: false,
      empty: false,
      operating: true,
      shopHydro: false,
      siteHydro: false,
    });
    expect(op.basis).toBe('fixed 9,000 kg');
  });

  it('weights: modelled = lump, allowance = 10 %, total = 110 %', () => {
    const { result } = run(eq);
    expect(result.weights.fabrication).toEqual({ modelled: 5000, allowance: 500, total: 5500 });
    close(result.weights.operating.allowance, 900);
    close(result.weights.siteHydro.total, 13750);
  });

  it('no liquid or test-water lines for a custom body; liquids entered on one are reported', () => {
    const { result } = run({ ...eq, liquids: [{ levelPct: 0.5, density: 800 }] });
    expect(result.lines.some((l) => l.category === 'liquid' || l.category === 'test-water')).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'evaluate.volume-missing',
        severity: 'warning',
        sourceId: EQ,
        path: 'liquids',
      }),
    );
  });

  it('a v1 result written before primitives/parts still parses, and unknown keys are kept', () => {
    const old = { equipmentId: EQ, lines: [], weights: run(eq).result.weights, diagnostics: [], cgMm: 1200 };
    const parsed = EquipmentResultSchema.safeParse(old);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ cgMm: 1200 });
  });

  it('the result validates against EquipmentResultSchema', () => {
    const { result } = run(eq);
    expect(EquipmentResultSchema.safeParse(result).success).toBe(true);
  });
});

describe('evaluateEquipment: supports (part instances bound to the shell)', () => {
  const SUP = uid('51');
  // The M1.10 body builder (custom lumps only) keeps these tests on the support line: the drum shell is
  // weighed by the element-stack builder, tested in body.test.ts.
  const SUP_ENV: EvaluationEnvironment = { ...ENV, builders: { body: customBodyBuilder } };
  const eq = equipment({
    id: EQ,
    type: 'vessel-horizontal',
    body: drumBody(),
    supports: [{ id: SUP, part: { partId: 'test-saddle', partVersion: '1.0.0', qty: 2 } }],
  });

  // Bindings: shell.OD = 2024, shell.t = 12 → D = 2024, t = max(12, 8) = 12; step table row 2000 →
  // h_web 350, ribs 3. Instance qty 2.
  //   web   0.3·2024 = 607.2 × 350 = 212 520 mm² = 0.21252 m² × 0.012 = 0.00255024 m³ × 7850 = 20.019384 kg × 2 = 40.038768
  //   base  657.2 × 200 = 131 440 mm² = 0.13144 m² × 0.012 = 0.00157728 m³ × 7850 = 12.381648 kg × 2 = 24.763296
  //   ribs  3 × 3.5 = 10.5 kg × 2 = 21
  //   hole  π/4·50² = 1963.495408 mm² × 0.012 m × 1e-6 = 2.356194e-5 m³ × 7850 = 0.184961267 kg × −4 = −0.739845069
  //   Σ = 40.038768 + 24.763296 + 21 − 0.739845069 = 85.062218931 kg
  const SADDLE_KG = 85.062218931;

  it('one line per support with the part category, label and derived ids', () => {
    const { result } = run(eq, SUP_ENV);
    expect(result.lines).toHaveLength(1);
    const line = result.lines[0]!;
    expect(line).toMatchObject({
      id: `${SUP}:part`,
      source: 'supports',
      sourceId: SUP,
      label: 'Test saddle × 2',
      category: 'support',
    });
    expect(line.primitives.map((p) => p.id)).toEqual([
      `${SUP}:part:web`,
      `${SUP}:part:base`,
      `${SUP}:part:ribs`,
      `${SUP}:part:hole`,
    ]);
    close(line.finishedKg, SADDLE_KG);
    // areaM2 = Σ signed: 0.21252·2 + 0.13144·2 − 0.0019634954085·4 = 0.68792 − 0.0078539816 = 0.6800660184 m²
    close(line.areaM2, 0.6800660184);
    // volumeM3 = Σ solid: 0.00255024·2 + 0.00157728·2 − 2.356194490e-5·4 = 0.00825504 − 0.0000942478 = 0.0081607922 m³
    close(line.volumeM3, 0.0081607922);
  });

  it('basis names each primitive and the line sum; part expansion lands in result.parts', () => {
    const { result } = run(eq, SUP_ENV);
    const line = result.lines[0]!;
    expect(line.basis).toMatch(/^web: plate-rect /);
    expect(line.basis).toContain('; ribs: rib set: fixed 10.5 kg × 2 = 21 kg'); // the primitive note leads its basis (ADR-0022)
    expect(line.basis.endsWith(' ⇒ 85.06 kg')).toBe(true);
    expect(line.provenance).toEqual([{ source: 'part test-saddle', datasetVersion: '1.0.0' }]);
    const use = result.parts!.find((p) => p.lineId === line.id)!;
    expect(use).toMatchObject({ partId: 'test-saddle', partVersion: '1.0.0', layer: 'builtin' });
    expect(use.inputs).toContainEqual({ name: 'D', value: 2024, unit: 'mm', source: 'binding' });
    expect(use.inputs).toContainEqual({ name: 'h_web', value: 350, unit: 'mm', source: 'table' });
    expect(use.basis[0]).toBe('D = 2024 mm (shell.OD)');
  });

  it('per-primitive results carry the resolved material for the MTO', () => {
    const { result } = run(eq, SUP_ENV);
    const web = result.primitives!.find((p) => p.id === `${SUP}:part:web`)!;
    expect(web).toMatchObject({ lineId: `${SUP}:part`, kind: 'plate-rect', qty: 2 });
    expect(web.material).toEqual({
      specId: 'sa-516-70',
      specName: 'SA-516 Gr.70',
      familyId: 'cs',
      form: 'plate',
    });
    close(web.finishedKg, 40.038768);
    const ribs = result.primitives!.find((p) => p.id === `${SUP}:part:ribs`)!;
    expect(ribs.material).toBeUndefined();
  });

  it('weights: support lands in all five buckets, preliminary allowance 10 %', () => {
    const { result } = run(eq, SUP_ENV);
    for (const b of ['fabrication', 'empty', 'operating', 'shopHydro', 'siteHydro'] as const) {
      close(result.weights[b].modelled, SADDLE_KG);
      close(result.weights[b].allowance, SADDLE_KG * 0.1);
      close(result.weights[b].total, SADDLE_KG * 1.1);
    }
  });

  it('reports the shell element as not evaluated yet and hydrotest without a volume model', () => {
    const { result } = run(eq, SUP_ENV);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'evaluate.builder-missing',
        severity: 'warning',
        sourceId: EQ,
        path: 'body.elements',
      }),
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'evaluate.volume-missing',
        severity: 'warning',
        sourceId: EQ,
        path: 'hydrotest',
      }),
    );
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('resolved: the parts used (pinned) and no dataset rows', () => {
    const { resolved } = run(eq, SUP_ENV);
    expect(resolved.parts).toEqual([SADDLE]);
    expect(resolved.datasetRows).toEqual({});
    expect(resolved.datasetVersions).toEqual({});
    expect(resolved.settings).toEqual(settings());
  });

  it('a project-referenced pack replaces the part table: row 0 → h_web 600, ribs 6', () => {
    // web 607.2 × 600 = 364 320 mm² × 0.012 m × 1e-6 = 0.00437184 m³ × 7850 = 34.318944 kg × 2 = 68.637888
    // base 24.763296 (unchanged); ribs 6 × 3.5 × 2 = 42; hole −0.739845069
    // Σ = 68.637888 + 24.763296 + 42 − 0.739845069 = 134.661338931 kg
    const { result, ctx } = run(eq, SUP_ENV, {
      scoped: {
        parts: [],
        datasetOverrides: [],
        specs: [],
        packs: [{ packId: 'acme-supports', name: 'ACME supports', version: '1.2.0' }],
      },
    });
    expect(ctx.diagnostics).toEqual([]);
    close(result.lines[0]!.finishedKg, 134.661338931);
    expect(result.lines[0]!.provenance).toContainEqual({
      source: 'pack acme-supports',
      datasetVersion: '1.2.0',
      layer: 'pack',
      rowId: 'saddle_dims|0',
    });
  });

  it('a pack the project does not reference is not used; a referenced pack that is not installed warns', () => {
    const { result } = run(eq, SUP_ENV);
    close(result.lines[0]!.finishedKg, SADDLE_KG);
    const { ctx } = run(
      eq,
      { ...SUP_ENV, packs: [] },
      {
        scoped: {
          parts: [],
          datasetOverrides: [],
          specs: [],
          packs: [{ packId: 'acme-supports', name: 'ACME supports', version: '1.2.0' }],
        },
      },
    );
    expect(ctx.diagnostics).toEqual([
      expect.objectContaining({
        code: 'evaluate.pack-missing',
        severity: 'warning',
        sourceId: 'acme-supports',
      }),
    ]);
  });

  it('an element-bound instance on an unknown element warns', () => {
    const { result } = run(
      {
        ...eq,
        supports: [
          { id: SUP, part: { partId: 'test-saddle', partVersion: '1.0.0', qty: 1, elementId: uid('ff') } },
        ],
      },
      SUP_ENV,
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'evaluate.element-unknown',
        severity: 'warning',
        sourceId: SUP,
        path: 'supports.0.part.elementId',
      }),
    );
  });
});

describe('evaluateEquipment: attachments (loose weights and parts)', () => {
  const A1 = uid('a1');
  const A2 = uid('a2');
  const eq = equipment({
    id: EQ,
    attachments: [
      { id: A1, loose: { description: 'Agitator', kg: 250, bucket: 'operating' } },
      { id: A2, loose: { description: 'Davit', kg: 100, bucket: 'empty' } },
    ],
  });

  it("loose 'operating' follows the loose rule row; 'empty' also counts in the empty weight", () => {
    const { result } = run(eq);
    const [op, em] = result.lines;
    expect(op).toMatchObject({
      id: `${A1}:loose`,
      source: 'attachments',
      sourceId: A1,
      label: 'Agitator',
      category: 'loose',
      finishedKg: 250,
    });
    expect(op!.bucketOverride).toBeUndefined();
    expect(em!.bucketOverride).toEqual({ empty: true });
    expect(em!.buckets).toEqual({
      fabrication: false,
      empty: true,
      operating: true,
      shopHydro: false,
      siteHydro: false,
    });
    // empty = 100; operating = 250 + 100 = 350; allowance 10 % → 35
    expect(result.weights.empty.modelled).toBe(100);
    expect(result.weights.operating).toEqual({ modelled: 350, allowance: 35, total: 385 });
    expect(result.weights.fabrication.modelled).toBe(0);
  });

  it('equipment rule-row and allowance-cell overrides apply', () => {
    const { result } = run({
      ...eq,
      attachments: [eq.attachments[0]!],
      settingsOverride: {
        ruleMatrix: {
          loose: { fabrication: true, empty: false, operating: false, shopHydro: false, siteHydro: false },
        },
      },
      allowanceOverride: { loose: { preliminary: 0.25 } },
    });
    // 250 kg in fabrication only, allowance 0.25 × 250 = 62.5
    expect(result.weights.fabrication).toEqual({ modelled: 250, allowance: 62.5, total: 312.5 });
    expect(result.weights.operating.modelled).toBe(0);
    expect(result.lines[0]!.allowancePct).toBe(0.25);
  });

  it('a part sized on equipment.operatingKg is evaluated in a second pass', () => {
    // Pass 1: lump operating 9000 at preliminary → total 9000 × 1.1 = 9900 kg (the anchor line excluded).
    // Pass 2: W = 9900 → m = 0.01 × 9900 = 99 kg, category welded-external (all buckets).
    // Final operating modelled = 9000 + 99 = 9099; allowance = 900 + 9.9 = 909.9.
    const { result } = run(
      equipment({
        id: EQ,
        body: { kind: 'custom', lump: { operating: 9000 } },
        attachments: [{ id: A1, part: { partId: 'test-anchor', partVersion: '1.0.0', qty: 1 } }],
      }),
    );
    const anchor = result.lines.find((l) => l.sourceId === A1)!;
    close(anchor.finishedKg, 99);
    close(result.weights.operating.modelled, 9099);
    close(result.weights.operating.allowance, 909.9);
    expect(codes(result.diagnostics)).not.toContain('part.binding-missing');
    expect(result.parts![0]!.inputs[0]).toEqual({ name: 'W', value: 9900, unit: 'kg', source: 'binding' });
    // Line order is the builders' order, not the evaluation order.
    expect(result.lines.map((l) => l.id)).toEqual([`${EQ}:lump:operating`, `${A1}:part`]);
  });

  it('an entered value wins over the equipment-weight binding: W = 5000 → 50 kg', () => {
    const { result } = run(
      equipment({
        id: EQ,
        body: { kind: 'custom', lump: { operating: 9000 } },
        attachments: [
          { id: A1, part: { partId: 'test-anchor', partVersion: '1.0.0', qty: 1, inputValues: { W: 5000 } } },
        ],
      }),
    );
    close(result.lines[1]!.finishedKg, 50);
  });
});

describe('evaluateEquipment: diagnostics flow into the result', () => {
  const A1 = uid('a1');
  const withPart = (partId: string, partVersion = '1.0.0') =>
    equipment({ id: EQ, attachments: [{ id: A1, part: { partId, partVersion, qty: 1 } }] });

  it('unknown part → part.not-found error and no line', () => {
    const { result } = run(withPart('no-such-part'));
    expect(result.lines).toEqual([]);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'part.not-found',
        severity: 'error',
        sourceId: A1,
        path: 'attachments.0.part.partId',
      }),
    );
  });

  it('missing pinned version → highest version with part.version-substituted', () => {
    const { result } = run(withPart('test-plate', '0.9.0'));
    close(result.lines[0]!.finishedKg, 78.5);
    expect(codes(result.diagnostics)).toContain('part.version-substituted');
  });

  it('unknown material warns and falls back to the plate default (78.5 kg)', () => {
    const { result } = run(withPart('test-odd-material'));
    close(result.lines[0]!.finishedKg, 78.5);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'material.unknown', severity: 'warning', sourceId: `${A1}:part:p` }),
    );
  });

  it('a negative line is 0 kg with line.negative-mass', () => {
    const { result } = run(withPart('test-hole'));
    expect(result.lines[0]!.finishedKg).toBe(0);
    expect(result.lines[0]!.areaM2).toBe(0);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'line.negative-mass', severity: 'warning', sourceId: `${A1}:part` }),
    );
  });

  it('sections without a builder yet are reported once each with a count', () => {
    const { result } = run(
      equipment({
        id: EQ,
        type: 'vessel-vertical',
        body: { kind: 'vessel', orientation: 'vertical', elements: [] },
        nozzles: [
          {
            id: uid('n1'),
            mark: 'N1',
            qty: 1,
            nps: 6,
            cls: 150,
            flangeType: 'WN',
            schedule: '40',
            blind: false,
            davit: false,
          },
          {
            id: uid('n2'),
            mark: 'N2',
            qty: 1,
            nps: 2,
            cls: 150,
            flangeType: 'WN',
            schedule: '80',
            blind: false,
            davit: false,
          },
        ],
        lining: [{ id: uid('i1'), elementIds: [], thickness: 3, density: 7850 }],
      }),
      // Every section has a default builder now; one without models a section whose builder is not shipped yet.
      { ...ENV, builders: { lining: undefined } as unknown as Builders },
    );
    const missing = result.diagnostics.filter((d) => d.code === 'evaluate.builder-missing');
    expect(missing.map((d) => d.path)).toEqual(['lining']);
    expect(missing[0]!.message).toContain('1 lining layer');
  });

  it('maturity warnings: detailed vessel without nozzles or supports', () => {
    const vessel = equipment({
      id: EQ,
      type: 'vessel-vertical',
      maturity: 'detailed',
      body: { kind: 'vessel', orientation: 'vertical', elements: [] },
    });
    const { result } = run(vessel);
    expect(result.diagnostics.filter((d) => d.code === 'maturity.mismatch').map((d) => d.path)).toEqual([
      'nozzles',
      'supports',
    ]);
    const { result: prelim } = run({ ...vessel, maturity: 'preliminary' });
    expect(codes(prelim.diagnostics)).not.toContain('maturity.mismatch');
    const { result: custom } = run(equipment({ id: EQ, maturity: 'detailed' }));
    expect(codes(custom.diagnostics)).not.toContain('maturity.mismatch');
  });
});

describe('evaluateEquipment: datasets', () => {
  const A1 = uid('a1');
  const eq = equipment({
    id: EQ,
    attachments: [{ id: A1, part: { partId: 'test-spool', partVersion: '1.0.0', qty: 1 } }],
  });

  it('pipe rows resolve through datasets/ with provenance in the line and the snapshot rows', () => {
    // kg/m = π·ρ·(OD − t)·t·1e-6 = π × 7850 × 90 × 10 × 1e-6 = π × 7.065 = 22.195352 kg/m; L = 1 m
    const { result, resolved } = run(eq);
    const line = result.lines[0]!;
    close(line.finishedKg, PI * 7.065);
    expect(line.provenance).toContainEqual({
      layer: 'builtin',
      datasetVersion: '1.0.0',
      rowId: '6|40',
      source: 'pipe.b36',
    });
    expect(line.basis).toContain('[pipe.b36 v1.0.0 row 6|40]');
    expect(Object.keys(resolved.datasetRows)).toEqual(['pipe.b36|6|40']);
    expect(resolved.datasetVersions).toEqual({ 'pipe.b36': '1.0.0' });
  });

  it('a project-scoped override changes the row and is named in the basis', () => {
    // wall 5: kg/m = π × 7850 × 95 × 5 × 1e-6 = π × 3.72875 = 11.714171 kg/m
    const { result } = run(eq, ENV, {
      scoped: {
        parts: [],
        datasetOverrides: [{ id: uid('d1'), dataset: 'pipe.b36', key: '6|40', values: { wallMm: 5 } }],
        specs: [],
        packs: [],
      },
    });
    close(result.lines[0]!.finishedKg, PI * 3.72875);
    expect(result.lines[0]!.basis).toContain('row 6|40 (project override)');
  });

  it('no datasets loaded → geometry.dataset-missing and 0 kg', () => {
    const { result } = run(eq, { ...ENV, datasets: undefined });
    expect(result.lines[0]!.finishedKg).toBe(0);
    expect(codes(result.diagnostics)).toContain('geometry.dataset-missing');
  });
});

describe('evaluateEquipment: liquids, test water and displacement (body builder supplies the volumes)', () => {
  // A stand-in vessel body builder: 10 m³ inside, levels 0 … 2000 mm, volume linear in level.
  const COMP: Compartment = {
    label: 'whole vessel',
    fullVolumeM3: 10,
    levelRangeMm: { min: 0, max: 2000 },
    volumeAtLevelM3: (l) => (10 * l) / 2000,
  };
  const body: Builder = () => ({ items: [], diagnostics: [], compartments: () => COMP });
  const env: EvaluationEnvironment = { ...ENV, builders: { body } };
  const I1 = uid('11');
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: { kind: 'vessel', orientation: 'vertical', elements: [] },
    internals: [
      {
        id: I1,
        kind: 'part',
        installedDuringTest: true,
        part: { partId: 'test-plate', partVersion: '1.0.0', qty: 1 },
      },
    ],
    liquids: [{ levelPct: 0.5, density: 800 }],
    hydrotest: { shopFill: 'full', siteFill: 'full' },
  });

  // Plate: 78.5 kg, 0.01 m³, installed during test, shop-fitted → displaces in all three fills.
  // Operating: level 0.5 × 2000 = 1000 → 5 m³; (5 − 0.01) × 800 = 4000 − 8 = 3992 kg
  // Shop / site test: (10 − 0.01) × 1000 = 9990 kg each
  it('builds liquid and test-water lines after the item lines', () => {
    const { result } = run(eq, env);
    expect(result.lines.map((l) => l.id)).toEqual([
      `${I1}:part`,
      `${EQ}:liquid:0`,
      `${EQ}:test-water:shop`,
      `${EQ}:test-water:site`,
    ]);
    const [, liquid, shop, site] = result.lines;
    close(liquid!.finishedKg, 3992);
    close(liquid!.volumeM3, 4.99);
    close(shop!.finishedKg, 9990);
    close(site!.finishedKg, 9990);
    expect(liquid!.allowancePct).toBe(0);
  });

  it('weights per bucket', () => {
    // fabrication = empty = 78.5; operating = 78.5 + 3992 = 4070.5; shop = site = 78.5 + 9990 = 10068.5
    // allowance: plate 7.85 (welded-internal, 10 %), liquids 0
    const { result } = run(eq, env);
    close(result.weights.fabrication.modelled, 78.5);
    close(result.weights.empty.modelled, 78.5);
    close(result.weights.operating.modelled, 4070.5);
    close(result.weights.operating.total, 4078.35);
    close(result.weights.shopHydro.modelled, 10068.5);
    close(result.weights.siteHydro.total, 10076.35);
  });

  it('an item not installed during the test does not displace: (10 − 0) × 1000 = 10 000 kg', () => {
    const { result } = run({ ...eq, internals: [{ ...eq.internals[0]!, installedDuringTest: false }] }, env);
    close(result.lines.find((l) => l.id === `${EQ}:test-water:site`)!.finishedKg, 10000);
    close(result.lines.find((l) => l.id === `${EQ}:liquid:0`)!.finishedKg, 4000);
  });

  it('test water density from the equipment settings override: 9.99 m³ × 1025 = 10 239.75 kg', () => {
    const { result } = run({ ...eq, settingsOverride: { testWaterDensity: 1025 } }, env);
    close(result.lines.find((l) => l.id === `${EQ}:test-water:site`)!.finishedKg, 10239.75);
  });
});

describe('evaluateProject', () => {
  const E1 = uid('e1');
  const E2 = uid('e2');
  const eqs = [
    equipment({
      id: E1,
      tag: 'P-1',
      qty: 2,
      body: { kind: 'custom', lump: { fabrication: 1000, operating: 2000 } },
    }),
    equipment({
      id: E2,
      tag: 'V-2',
      subCategoryId: SUBCAT_B,
      maturity: 'detailed',
      attachments: [{ id: uid('a1'), loose: { description: 'Pump', kg: 250, bucket: 'operating' } }],
    }),
  ];

  it('results per equipment in project order; totals × qty', () => {
    // E1 per unit: fabrication 1000 + 100 allowance; operating 2000 + 200; × qty 2
    // E2 (detailed, 4 %): operating 250 + 10
    // fabrication: modelled 2000, allowance 200, total 2200
    // operating: modelled 4000 + 250 = 4250, allowance 400 + 10 = 410, total 4660
    const r = evaluateProject(project(eqs), ENV);
    expect(r.projectId).toBe(project(eqs).id);
    expect(r.equipment.map((e) => e.result.equipmentId)).toEqual([E1, E2]);
    expect(r.totals.fabrication).toEqual({ modelled: 2000, allowance: 200, total: 2200 });
    expect(r.totals.operating).toEqual({ modelled: 4250, allowance: 410, total: 4660 });
    expect(r.totals.empty).toEqual({ modelled: 0, allowance: 0, total: 0 });
  });

  it('totals by sub-category in sub-category order, × qty', () => {
    const r = evaluateProject(project(eqs), ENV);
    expect(r.subCategories.map((s) => s.subCategoryId)).toEqual([SUBCAT_A, SUBCAT_B]);
    expect(r.subCategories[0]!.weights.operating.total).toBe(4400);
    expect(r.subCategories[1]!.weights.operating.total).toBe(260);
    expect(r.subCategories[1]!.weights.fabrication.total).toBe(0);
  });

  it('soft items: datasheet/preliminary equipment by fabrication total × qty, heaviest first', () => {
    const r = evaluateProject(
      project([
        ...eqs,
        equipment({
          id: uid('e3'),
          tag: 'P-3',
          maturity: 'datasheet',
          body: { kind: 'custom', lump: { fabrication: 3000 } },
        }),
      ]),
      ENV,
    );
    // P-3: 3000 × 1.18 = 3540; P-1: 1100 × 2 = 2200; V-2 is detailed
    expect(r.softItems).toEqual([
      { equipmentId: uid('e3'), tag: 'P-3', maturity: 'datasheet', qty: 1, fabricationKg: 3540 },
      { equipmentId: E1, tag: 'P-1', maturity: 'preliminary', qty: 2, fabricationKg: 2200 },
    ]);
  });

  it('is deterministic: two evaluations are deep-equal', () => {
    const p = project(eqs);
    expect(evaluateProject(p, ENV)).toEqual(evaluateProject(p, ENV));
  });

  it('library problems are project diagnostics, reported once', () => {
    const r = evaluateProject(
      project(eqs, {
        scoped: {
          parts: [],
          datasetOverrides: [{ id: uid('d1'), dataset: 'no.such', key: 'x', values: { a: 1 } }],
          specs: [],
          packs: [],
        },
      }),
      ENV,
    );
    expect(codes(r.diagnostics)).toEqual(['dataset.override-unknown-dataset']);
    expect(
      r.equipment.every((e) => !codes(e.result.diagnostics).includes('dataset.override-unknown-dataset')),
    ).toBe(true);
  });

  it('never throws on an empty environment', () => {
    const r = evaluateProject(project(eqs), {});
    expect(r.equipment).toHaveLength(2);
  });
});

describe('builders can be replaced', () => {
  it('a caller-supplied section builder adds its lines in section order', () => {
    const nozzles: Builder = (ctx) => ({
      items: [
        {
          line: {
            id: `${ctx.equipment.id}:n`,
            source: 'nozzles',
            sourceId: ctx.equipment.id,
            label: 'Nozzle stand-in',
            category: 'nozzle',
            primitives: [{ id: `${ctx.equipment.id}:n:f`, kind: 'fixed', params: { kg: 12 }, qty: 1 }],
            flags: {},
          },
        },
      ],
      diagnostics: [],
    });
    const { result } = run(equipment({ id: EQ, body: { kind: 'custom', lump: { fabrication: 100 } } }), {
      ...ENV,
      builders: { nozzles },
    });
    expect(result.lines.map((l) => l.source)).toEqual(['custom', 'nozzles']);
    expect(result.weights.fabrication.modelled).toBe(112);
  });

  it('a builder that throws is a diagnostic, not a crash', () => {
    const bad: Builder = () => {
      throw new Error('boom');
    };
    const { result } = run(equipment({ id: EQ }), { ...ENV, builders: { attachments: bad } });
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'evaluate.builder-failed',
        severity: 'error',
        sourceId: EQ,
        path: 'attachments',
      }),
    );
  });
});

describe('createEvaluationContext: materials from the materials dataset (ADR-0026)', () => {
  // A synthetic `materials` dataset (oet-datasets 1.0.0 layout), NOT catalogue data: family "cs" at a round
  // 1000 kg/m³ so the PLATE part (V = 1 m × 1 m × 0.01 m = 0.01 m³) weighs 0.01 × 1000 = 10 kg from it,
  // against 0.01 × 7850 = 78.5 kg from the env.materials fixture.
  const MATERIALS = {
    name: 'materials',
    version: '9.9.9',
    kind: 'preset',
    source: 'synthetic materials fixture',
    units: { density: 'kg/m3' },
    columns: ['id', 'kind', 'name', 'familyId', 'form', 'density', 'aliases'],
    rows: [
      ['cs', 'family', 'Carbon steel', null, null, 1000, 'CS'],
      ['sa-516-70', 'spec', 'SA-516 Gr.70', 'cs', 'plate', null, null],
    ],
  };
  const eq = equipment({
    id: EQ,
    attachments: [{ id: uid('a1'), part: { partId: 'test-plate', partVersion: '1.0.0', qty: 1 } }],
  });
  const env = (materials?: EvaluationEnvironment['materials']): EvaluationEnvironment => ({
    parts: { builtin: [PLATE] },
    datasets: buildDatasetIndex([PIPE, MATERIALS]).index,
    ...(materials ? { materials } : {}),
  });

  it('without env.materials, families and built-in specs come from the dataset: plate 0.01 m³ × 1000 = 10 kg', () => {
    const { result, ctx } = run(eq, env());
    expect(ctx.materials.diagnostics).toEqual([]);
    close(result.lines[0]!.finishedKg, 10);
    expect(result.primitives![0]!.material).toMatchObject({ specId: 'sa-516-70', familyId: 'cs' });
  });

  it('env.materials, when given, wins over the dataset: 0.01 × 7850 = 78.5 kg', () => {
    const { result } = run(
      eq,
      env({ families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' }),
    );
    close(result.lines[0]!.finishedKg, 78.5);
  });
});
