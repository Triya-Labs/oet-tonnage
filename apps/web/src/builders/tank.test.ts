// Tank tab model (ADR-0077): rows with the kernel's line ids, write-back into the body, cell rules and the
// kernel-fed computed cells. Expected values are derived by hand in the comments.
import { TankBodySchema, type EvaluatedLine, type TankBody } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell, type Column } from '../components/table/columns';
import {
  bottomColumns,
  bottomRow,
  courseColumns,
  courseRows,
  coursesOf,
  curbRow,
  girderColumns,
  girderRows,
  handrailRow,
  newCourse,
  newGirder,
  roofColumns,
  roofPartRows,
  roofStructureHint,
  roofRow,
  rowWeight,
  shellColumns,
  shellRow,
  stairsColumns,
  stairsRow,
  tankDiagnostics,
  withBottomRow,
  withCurbRow,
  withHandrailRow,
  withRoofPartRow,
  withRoofRow,
  withRoofType,
  withStairsRow,
  withStairsType,
} from './tank';

const EQ = 'eq1';
const BODY: TankBody = {
  kind: 'tank',
  diameter: 20000,
  courses: [
    { height: 2400, thickness: 14 },
    { height: 2400, thickness: 10, materialSpecId: 'sa-516-70' },
    { height: 2400, thickness: 6 },
  ],
  plateLength: 10000,
  bottom: { type: 'flat', sketchThickness: 6 },
  roof: { type: 'cone-self', thickness: 5, slope: 0.0625 },
  windGirders: [{ elevation: 3600 }],
};
const line = (id: string, finishedKg: number, over: Partial<EvaluatedLine> = {}): EvaluatedLine =>
  ({
    id,
    source: 'elements',
    sourceId: EQ,
    label: id,
    category: 'pressure',
    primitives: [],
    flags: {},
    finishedKg,
    basis: `basis of ${id}`,
    provenance: [],
    buckets: {},
    allowancePct: 0,
    ...over,
  }) as unknown as EvaluatedLine;

const common = { unitSystem: 'metric' as const };
const none = new Map<string, string>();
const find = <R>(cols: Column<R>[], id: string) => cols.find((c) => c.id === id)!;

describe('tank rows', () => {
  it('courses carry the kernel line ids, bottom first, and write back without ids', () => {
    const rows = courseRows(EQ, BODY);
    expect(rows.map((r) => r.id)).toEqual(['eq1:course:0', 'eq1:course:1', 'eq1:course:2']);
    expect(coursesOf(rows, BODY.courses)).toEqual(BODY.courses);
    // A tank keeps at least one course: an emptied table changes nothing.
    expect(coursesOf([], BODY.courses)).toBe(BODY.courses);
    expect(newCourse(BODY)).toEqual({ height: 2400, thickness: 6 });
  });

  it('wind girders carry <eq>:wind-girder:<i>; a new one sits halfway up the shell', () => {
    expect(girderRows(EQ, BODY).map((r) => r.id)).toEqual(['eq1:wind-girder:0']);
    // Shell height 3 × 2400 = 7200 → 3600.
    expect(newGirder(BODY)).toEqual({ elevation: 3600 });
  });

  it('a stiffener grid is written only when entered; half a grid is kept and flagged', () => {
    const row = bottomRow(EQ, BODY);
    expect(withBottomRow(BODY, row).bottom).toEqual(BODY.bottom);
    const half = withBottomRow(BODY, { ...row, stiffenerSection: 'ISA 50X50X6' });
    expect(half.bottom.stiffeners).toEqual({ sectionId: 'ISA 50X50X6', spacing: 0 });
    const full = withBottomRow(BODY, { ...row, stiffenerSection: 'ISA 50X50X6', stiffenerSpacing: 1500 });
    expect(full.bottom.stiffeners).toEqual({ sectionId: 'ISA 50X50X6', spacing: 1500 });
    expect(withBottomRow(full, bottomRow(EQ, { ...full, bottom: { ...full.bottom } })).bottom).toEqual(
      full.bottom,
    );
    const { stiffenerSection: _a, stiffenerSpacing: _b, ...noGrid } = bottomRow(EQ, full);
    const cleared = withBottomRow(full, noGrid);
    expect(cleared.bottom).not.toHaveProperty('stiffeners');
  });

  it('changing the roof type drops unused fields and seeds the needed ones', () => {
    const cone = roofRow(EQ, BODY);
    const dome = withRoofType(cone, 'dome', 20000);
    expect(dome).not.toHaveProperty('slope');
    expect(dome.domeRadius).toBe(20000);
    const flat = withRoofType(dome, 'flat', 20000);
    expect(flat).not.toHaveProperty('domeRadius');
    // Back to a cone: the 1:16 minimum slope.
    expect(withRoofType(flat, 'cone-supported', 20000).slope).toBe(0.0625);
    const body = withRoofRow(BODY, flat);
    expect(body.roof).toEqual({ type: 'flat', thickness: 5 });
    expect(TankBodySchema.safeParse(body).success).toBe(true);
  });

  it('roof structure rows: ticking seeds a blank section and one member, unticking removes it', () => {
    const [rafters] = roofPartRows(EQ, BODY);
    expect(rafters).toEqual({ id: 'eq1:roof:rafters', part: 'rafters', fitted: false });
    const on = withRoofPartRow(BODY, { ...rafters!, fitted: true });
    expect(on.roof.rafters).toEqual({ sectionId: '', count: 1 });
    const set = withRoofPartRow(on, {
      ...roofPartRows(EQ, on)[0]!,
      sectionId: 'ISMC 100',
      count: 24,
      length: 8000,
    });
    expect(set.roof.rafters).toEqual({ sectionId: 'ISMC 100', count: 24, length: 8000 });
    expect(withRoofPartRow(set, { ...roofPartRows(EQ, set)[0]!, fitted: false }).roof).not.toHaveProperty(
      'rafters',
    );
  });

  it('ticking a roof-structure row takes the IS 803 count once; an entered count is kept; a 0 default falls back to one', () => {
    const [rafters] = roofPartRows(EQ, BODY);
    // 20 000 ID: ceil(π × 20 000 ÷ 2000) = ceil(31.4) = 32 rafters.
    const on = withRoofPartRow(BODY, { ...rafters!, fitted: true }, 32);
    expect(on.roof.rafters?.count).toBe(32);
    const own = withRoofPartRow(on, { ...roofPartRows(EQ, on)[0]!, count: 24 }, 32);
    expect(own.roof.rafters?.count).toBe(24);
    // A small tank's default is no girders: ticking girders still gives one, never 0.
    const [, girders] = roofPartRows(EQ, BODY);
    expect(withRoofPartRow(BODY, { ...girders!, fitted: true }, 0).roof.girders?.count).toBe(1);
    expect(withRoofPartRow(BODY, { ...girders!, fitted: true }).roof.girders?.count).toBe(1);
  });

  it('the roof-structure hint states the default counts and passes the kernel warnings through', () => {
    const base = roofStructureHint(undefined, 20000, 'metric');
    expect(base).toMatch(/^Rafters, girders and columns/);
    const def = {
      counts: { rafters: 32, girders: 4, columns: 5 },
      provenance: [],
      diagnostics: [{ severity: 'warning' as const, code: 'x', message: 'Span is large.' }],
    };
    const hint = roofStructureHint(def, 20000, 'metric');
    expect(hint).toMatch(/IS 803 default for ID 20000 mm: 32 rafters, 4 girders, 5 columns\./);
    expect(hint.endsWith('Span is large.')).toBe(true);
    // No counts (rule rows missing): only the warning.
    const none = roofStructureHint(
      { provenance: [], diagnostics: [{ severity: 'warning', code: 'y', message: 'No default.' }] },
      20000,
      'metric',
    );
    expect(none.endsWith('No default.')).toBe(true);
    expect(none).not.toMatch(/IS 803 default for ID/);
  });

  it('curb angle: never added by itself; ticking Fitted takes the IS 803 seed once', () => {
    expect(curbRow(EQ, BODY)).toEqual({ id: 'eq1:curb-angle', fitted: false });
    const on = withCurbRow(BODY, { id: 'eq1:curb-angle', fitted: true }, 'ISA 65X65X6');
    expect(on.curbAngle).toEqual({ sectionId: 'ISA 65X65X6' });
    // An entered section is kept; another seed does not replace it.
    const own = withCurbRow(
      on,
      { id: 'eq1:curb-angle', fitted: true, sectionId: 'ISA 75X75X8' },
      'ISA 65X65X6',
    );
    expect(own.curbAngle).toEqual({ sectionId: 'ISA 75X75X8' });
    expect(withCurbRow(own, { id: 'eq1:curb-angle', fitted: false })).not.toHaveProperty('curbAngle');
    // No suggestion (datasets loading): a blank section the cell flags.
    expect(withCurbRow(BODY, { id: 'eq1:curb-angle', fitted: true }).curbAngle).toEqual({ sectionId: '' });
  });

  it('stairs: ticking seeds a spiral up the shell; the type switch drops the other type’s fields', () => {
    const on = withStairsRow(BODY, { id: 'eq1:stairs', fitted: true });
    expect(on.stairs).toEqual({ type: 'spiral', height: 7200 });
    const spiral = { ...stairsRow(EQ, on), turns: 1.5, width: 800, stringerSectionId: 'ISMC 100' };
    const ladder = withStairsType({ ...spiral, type: 'spiral' }, 'ladder');
    expect(ladder).toEqual({ id: 'eq1:stairs', fitted: true, type: 'ladder', height: 7200 });
    const caged = withStairsType({ ...ladder, cage: true }, 'spiral');
    expect(caged).not.toHaveProperty('cage');
    expect(withStairsRow(on, { id: 'eq1:stairs', fitted: false })).not.toHaveProperty('stairs');
  });

  it('roof handrail: ticking seeds a full circle; kg/m stays empty (the preset)', () => {
    const on = withHandrailRow(BODY, { id: 'eq1:roof-handrail', fitted: true });
    expect(on.roofHandrail).toEqual({ spanDeg: 360 });
    expect(handrailRow(EQ, on)).toEqual({ id: 'eq1:roof-handrail', fitted: true, spanDeg: 360 });
    expect(withHandrailRow(on, { id: 'eq1:roof-handrail', fitted: false })).not.toHaveProperty(
      'roofHandrail',
    );
  });
});

describe('kernel results', () => {
  it('a row’s weight sums its line and sub-lines, not a neighbour with a longer id', () => {
    const lines = [
      line('eq1:roof:plate', 100),
      line('eq1:roof:rafters', 40),
      line('eq1:roof-handrail', 7),
      line('eq1:bottom:sketch', 9, { orderedKg: 10 }),
    ];
    expect(rowWeight(lines, 'eq1:roof', common)?.kg).toBe(140);
    expect(rowWeight(lines, 'eq1:roof-handrail', common)?.kg).toBe(7);
    expect(rowWeight(lines, 'eq1:bottom', common)).toMatchObject({ kg: 9, orderedKg: 10 });
    expect(rowWeight(lines, 'eq1:stairs', common)).toBeNull();
  });

  it('diagnostics are keyed by the body path; info is left out and checks are distinct', () => {
    const d = tankDiagnostics([
      { severity: 'error', code: 'tank.roof-slope-missing', message: 'slope!', path: 'body.roof.slope' },
      {
        severity: 'warning',
        code: 'tank.girder-size-missing',
        message: 'girder!',
        path: 'body.windGirders.0.sectionId',
      },
      { severity: 'info', code: 'tank.roof-field-ignored', message: 'ignored', path: 'body.roof.slope' },
      {
        severity: 'warning',
        code: 'evaluate.builder-missing',
        message: 'rafters later',
        path: 'body.roof.rafters',
      },
      { severity: 'warning', code: 'nozzle.x', message: 'not a tank thing', path: 'nozzles.0.nps' },
    ]);
    expect(d.byPath.get('roof.slope')).toBe('slope!');
    expect(d.byPath.get('windGirders.0.sectionId')).toBe('girder!');
    expect(d.checks).toEqual(['slope!', 'girder!', 'rafters later']);
  });
});

describe('tank columns', () => {
  const lines = [line('eq1:course:0', 5000, { orderedKg: 5600 })];
  const courseCols = courseColumns({
    ...common,
    specs: [],
    formDefaultName: 'SA-516 70',
    body: BODY,
    lines,
    kernel: new Map([['courses.1.height', 'kernel says no']]),
  });
  const rows = courseRows(EQ, BODY);

  it('plates per course come from the kernel: ceil(π × (20000 + 14) ÷ 10000) = ceil(6.2864) = 7', () => {
    const plates = find(courseCols, 'plates');
    expect(formatCell(plates, rows[0]!)).toBe('7');
    // Course 3: t = 6 → Dm 20006 → 6.2851 → 7 plates too.
    expect(formatCell(plates, rows[2]!)).toBe('7');
    expect(plates.basis?.(rows[0]!)).toContain('ceil(π × 20014 ÷ 10000) = 7');
  });

  it('elevations stack from the bottom plate and the weights read the course line', () => {
    expect(formatCell(find(courseCols, 'from'), rows[1]!)).toBe('2400');
    expect(formatCell(find(courseCols, 'to'), rows[1]!)).toBe('4800');
    expect(formatCell(find(courseCols, 'weight'), rows[0]!)).toBe('5000');
    expect(formatCell(find(courseCols, 'ordered'), rows[0]!)).toBe('5600');
    expect(formatCell(find(courseCols, 'weight'), rows[1]!)).toBe('—');
  });

  it('a cleared course height becomes 0 with an error; the kernel message lands on its cell', () => {
    const h = find(courseCols, 'height');
    const cleared = h.set!(rows[0]!, null);
    expect(cleared.height).toBe(0);
    expect(validateCell(h, cleared, rows)).toBe('Must be more than 0.');
    expect(validateCell(h, rows[1]!, rows)).toBe('kernel says no');
    expect(parseCell(h, '2.4 m', rows[0]!)).toEqual({ ok: true, value: 2400 });
  });

  it('the material cell shows the form-default until a spec is chosen, and clearing removes the key', () => {
    const m = find(courseCols, 'material');
    expect(formatCell(m, rows[0]!)).toBe('SA-516 70 (default)');
    expect(m.set!(rows[1]!, null)).not.toHaveProperty('materialSpecId');
  });

  it('the shell row totals the plates and the shell height', () => {
    const cols = shellColumns({ ...common, kernel: none, lines, body: BODY, equipmentId: EQ });
    const row = shellRow(BODY);
    // 3 courses × 7 plates; 3 × 2400 mm.
    expect(formatCell(find(cols, 'plates'), row)).toBe('21');
    expect(formatCell(find(cols, 'height'), row)).toBe('7200');
    expect(validateCell(find(cols, 'diameter'), { ...row, diameter: 0 }, [row])).toBe('Must be more than 0.');
  });

  it('roof cells refuse fields the roof type does not use', () => {
    const cols = roofColumns({
      ...common,
      body: BODY,
      lapPct: 0.05,
      lines: [],
      kernel: none,
      sectionKnown: () => true,
    });
    const flat = withRoofType(roofRow(EQ, BODY), 'flat', 20000);
    expect(validateCell(find(cols, 'slope'), { ...flat, slope: 0.1 }, [])).toBe(
      'A flat has no slope; clear it.',
    );
    expect(validateCell(find(cols, 'slope'), flat, [])).toBeUndefined();
    const cone = roofRow(EQ, BODY);
    expect(validateCell(find(cols, 'domeRadius'), { ...cone, domeRadius: 9000 }, [])).toContain(
      'has no dome radius',
    );
    // Cone, slope 0.0625, Dr = 20000 + 2 × 6 = 20012 → rise = 0.0625 × 10006 = 625.375 mm → "625".
    expect(formatCell(find(cols, 'rise'), cone)).toBe('625');
  });

  it('a stiffener section the datasets do not know is flagged; half a grid is flagged on both cells', () => {
    const cols = bottomColumns({
      ...common,
      body: BODY,
      lapPct: 0.05,
      lines: [],
      kernel: none,
      sectionKnown: (d) => d === 'ISA 50X50X6',
    });
    const row = bottomRow(EQ, BODY);
    const unknown = { ...row, stiffenerSection: 'NOPE', stiffenerSpacing: 1500 };
    expect(validateCell(find(cols, 'stiffenerSection'), unknown, [])).toBe(
      'No section “NOPE” in the section datasets.',
    );
    const half = { ...row, stiffenerSection: 'ISA 50X50X6' };
    expect(validateCell(find(cols, 'stiffenerSpacing'), half, [])).toBe(
      'Enter both the stiffener section and the spacing, or clear both.',
    );
    expect(validateCell(find(cols, 'stiffenerSection'), { ...row }, [])).toBeUndefined();
    // Db = 20000 + 2 × 14 + 2 × 50 = 20128 mm.
    expect(formatCell(find(cols, 'diameter'), row)).toBe('20128');
    // Lap empty → the project's 5 %.
    expect(formatCell(find(cols, 'lapPct'), row)).toBe('5 (project)');
  });

  it('a wind girder with no section shows the IS 803 default, a built-up one says so', () => {
    const cols = girderColumns({
      ...common,
      body: BODY,
      lines: [],
      kernel: none,
      sectionKnown: () => true,
      defaultFor: (z) => (z === 3600 ? { label: '2 × ISA 100X75X8', kgPerM: 24 } : undefined),
    });
    const [g] = girderRows(EQ, BODY);
    expect(formatCell(find(cols, 'sectionId'), g!)).toBe('IS 803: 2 × ISA 100X75X8');
    expect(formatCell(find(cols, 'sectionId'), { ...g!, elevation: 100 })).toBe('IS 803 default');
    expect(formatCell(find(cols, 'sectionId'), { ...g!, builtUp: [{} as never] })).toBe(
      'Built-up (see Library)',
    );
    expect(formatCell(find(cols, 'builtUp'), { ...g!, builtUp: [{} as never, {} as never] })).toBe('2 parts');
  });

  it('weight per length is in kg/m or lb/ft with the project, stored in kg/m (ADR-0096)', () => {
    const imperial = { unitSystem: 'imperial' as const };
    const cols = stairsColumns({ ...imperial, lines: [], kernel: none, sectionKnown: () => true });
    const col = find(cols, 'kgPerM');
    expect(col.unit).toBe('lb/ft');
    expect(
      find(stairsColumns({ ...common, lines: [], kernel: none, sectionKnown: () => true }), 'kgPerM').unit,
    ).toBe('kg/m');
    // 10 lb/ft × 1.48816394 kg/m per lb/ft = 14.88 kg/m, stored in kg/m.
    const row = { id: 'eq1:stairs', fitted: true, type: 'ladder' as const, height: 6000 };
    const parsed = parseCell(col, '10', row);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const next = col.set!(row, parsed.value);
      expect((next as { kgPerM?: number }).kgPerM).toBeCloseTo(14.8816, 3);
      expect(formatCell(col, next)).toBe('10.00');
    }
  });

  it('a ladder has no turns, a spiral has no cage', () => {
    const cols = stairsColumns({ ...common, lines: [], kernel: none, sectionKnown: () => true });
    const ladder = { id: 'eq1:stairs', fitted: true, type: 'ladder' as const, height: 6000 };
    expect(validateCell(find(cols, 'turns'), { ...ladder, turns: 2 }, [])).toBe(
      'A ladder has no turns; clear it.',
    );
    const spiral = { ...ladder, type: 'spiral' as const };
    expect(validateCell(find(cols, 'cage'), { ...spiral, cage: true }, [])).toBe(
      'A spiral stairway has no cage; clear it.',
    );
    // An unfitted row takes no values.
    expect(validateCell(find(cols, 'height'), { id: 'eq1:stairs', fitted: false, height: 5 }, [])).toBe(
      'Tick Fitted first, or clear this cell.',
    );
  });
});
