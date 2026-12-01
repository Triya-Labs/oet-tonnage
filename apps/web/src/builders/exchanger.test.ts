// Exchanger tab model (PRD §9, ADR-0058): applying TEMA defaults, the single-object tables written back into the
// body, cell parsing and the "has no …" refusals, and the exchanger quick-start. Expected values are hand-derived
// in comments; the kernel's own formulas are tested in packages/core.
import { EquipmentSchema, type ExchangerBody } from '@oet/tonnage-core';
import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, validateCell } from '../components/table/columns';
import {
  DEFAULT_TUBESHEET_THICKNESS_MM,
  HARDWARE_SEEDS,
  applyTemaDefaults,
  bafflesColumns,
  bafflesOf,
  bafflesRow,
  firstShell,
  hardwareColumns,
  hardwareRows,
  seedHardware,
  temaOptions,
  temaSummary,
  tubesColumns,
  tubesOf,
  tubesRow,
  tubesheetColumns,
  tubesheetRows,
  tubesheetsOf,
  withHardwareRow,
} from './exchanger';
import {
  defaultExchangerQuickStart,
  exchangerQuickStartEquipment,
  validateExchangerQuickStart,
} from './exchangerQuickstart';

function ids() {
  let n = 0;
  return () => `0190a1b2-0000-7000-8000-${(++n).toString(16).padStart(12, '0')}`;
}

const body = (over: Partial<ExchangerBody> = {}): ExchangerBody => ({
  kind: 'exchanger',
  orientation: 'horizontal',
  elements: [
    { id: 'shell-1', type: 'shell', diameterBasis: 'ID', diameter: 800, thickness: 12, length: 6000 },
  ],
  tema: { front: 'B', shell: 'E', rear: 'U' },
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
  tubesheets: [],
  baffles: { type: 'single', cutPct: 0.25, thickness: 6 },
  ...over,
});

const common = { unitSystem: 'metric' as const };
const none = new Map<string, string>();

describe('TEMA letters', () => {
  it('offers every letter of a position with its name', () => {
    expect(temaOptions('rear').map((o) => o.value)).toEqual(['L', 'M', 'N', 'P', 'S', 'T', 'U', 'W']);
    expect(temaOptions('rear').find((o) => o.value === 'U')!.label).toBe('U — U-tube bundle');
  });

  it('summarises what a type implies and is null for an unknown one', () => {
    expect(temaSummary({ front: 'A', shell: 'E', rear: 'S' })).toEqual([
      'Floating-head bundle (two tubesheets)',
      'Tubesheets: stationary + floating',
      'Floating head cover inside the shell cover',
      'Split backing ring',
    ]);
    expect(temaSummary({ front: 'A', shell: 'Z', rear: 'S' })).toBeNull();
  });

  it('reads the first shell as an inside diameter', () => {
    expect(firstShell(body().elements)).toEqual({ id: 800, thickness: 12, length: 6000 });
    // OD basis: ID = 824 − 2 × 12 = 800.
    expect(
      firstShell([
        { id: 's', type: 'shell', diameterBasis: 'OD', diameter: 824, thickness: 12, length: 100 },
      ]),
    ).toEqual({ id: 800, thickness: 12, length: 100 });
    expect(firstShell([])).toBeNull();
  });
});

describe('apply TEMA defaults', () => {
  it('BEU: bonnet + channel, shell, rear 2:1 head; one stationary tubesheet; U-tubes on', () => {
    const r = applyTemaDefaults(body(), ids());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // KERNEL §6.1 table: front B = head + channel, shell E = shell, rear U = head → four elements.
    expect(r.body.elements.map((e) => e.type)).toEqual(['head-ellip', 'spool', 'shell', 'head-ellip']);
    expect(r.body.tubesheets).toEqual([{ type: 'stationary', thickness: DEFAULT_TUBESHEET_THICKNESS_MM }]);
    expect(r.body.tubes.uTube).toBe(true);
    // The shell keeps its size: seeded from the first shell.
    expect(firstShell(r.body.elements)).toEqual({ id: 800, thickness: 12, length: 6000 });
  });

  it('AES: flat cover + channel, shell, shell cover + head; stationary + floating; straight tubes', () => {
    const r = applyTemaDefaults(
      body({ tema: { front: 'A', shell: 'E', rear: 'S' }, tubes: { ...body().tubes, uTube: true } }),
      ids(),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.elements.map((e) => e.type)).toEqual([
      'head-flat',
      'spool',
      'shell',
      'spool',
      'head-ellip',
    ]);
    expect(r.body.tubesheets.map((s) => s.type)).toEqual(['stationary', 'floating']);
    expect(r.body.tubes.uTube).toBe(false);
  });

  it('keeps the first tubesheet thickness and materials already entered', () => {
    const r = applyTemaDefaults(
      body({ tubesheets: [{ type: 'fixed', thickness: 65, materialSpecId: 'sa-516-70' }] }),
      ids(),
    );
    if (!r.ok) throw new Error('expected ok');
    expect(r.body.tubesheets).toEqual([{ type: 'stationary', thickness: 65, materialSpecId: 'sa-516-70' }]);
  });

  it('seeds a longitudinal baffle for F, G and H and keeps one that is entered', () => {
    const f = applyTemaDefaults(body({ tema: { front: 'A', shell: 'F', rear: 'U' } }), ids());
    if (!f.ok) throw new Error('expected ok');
    // Length = tube length, height = shell ID.
    expect(f.body.longitudinalBaffle).toEqual({
      length: 6000,
      height: 800,
      thickness: HARDWARE_SEEDS.longitudinalBaffleThicknessMm,
    });
    const kept = applyTemaDefaults(
      body({
        tema: { front: 'A', shell: 'F', rear: 'U' },
        longitudinalBaffle: { length: 1, height: 2, thickness: 3 },
      }),
      ids(),
    );
    if (!kept.ok) throw new Error('expected ok');
    expect(kept.body.longitudinalBaffle).toEqual({ length: 1, height: 2, thickness: 3 });
  });

  it('refuses unknown letters and a body without a sized shell', () => {
    expect(applyTemaDefaults(body({ tema: { front: 'A', shell: 'Z', rear: 'U' } }), ids())).toMatchObject({
      ok: false,
    });
    expect(applyTemaDefaults(body({ elements: [] }), ids())).toMatchObject({ ok: false });
  });
});

describe('tubes table', () => {
  const cols = tubesColumns({
    ...common,
    tubeSpecs: [],
    formDefaultName: 'SA-179',
    estimate: { countEstimated: 120, holesEstimated: 240, note: '120 tubes estimated: …' },
    kernel: none,
  });
  const col = (id: string) => cols.find((c) => c.id === id)!;
  const row = tubesRow(body().tubes);

  it('round-trips the row through the body', () => {
    expect(tubesOf(row)).toEqual(body().tubes);
  });

  it('parses a layout choice into the number and a cleared count removes the key', () => {
    expect(parseCell(col('layoutDeg'), '90° square', row)).toEqual({ ok: true, value: '90' });
    expect(col('layoutDeg').set!(row, '90')).toMatchObject({ layoutDeg: 90 });
    const withCount = col('count').set!(row, 150);
    expect(withCount.count).toBe(150);
    expect(col('count').set!(withCount, null)).not.toHaveProperty('count');
  });

  it('shows a BWG wall as the gauge number and a mm wall in the project unit', () => {
    const bwg = { ...row, wallBasis: 'BWG' as const, wall: 14 };
    expect(formatCell(col('wall'), bwg)).toBe('14');
    expect(parseCell(col('wall'), 'BWG 16', bwg)).toEqual({ ok: true, value: 16 });
    expect(parseCell(col('wall'), 'abc', bwg).ok).toBe(false);
    expect(formatCell(col('wall'), row)).toBe('2.00');
    expect(parseCell(col('wall'), '2.5', row)).toEqual({ ok: true, value: 2.5 });
  });

  it('shows tube dimensions to 0.01 mm, so 19.05 and 25.4 read as entered', () => {
    expect(formatCell(col('od'), row)).toBe('19.05');
    expect(formatCell(col('pitch'), { ...row, pitch: 25.4 })).toBe('25.40');
    // Lengths elsewhere keep the project's 1 mm step (PRD §20).
    expect(formatCell(col('length'), row)).toBe('6000');
  });

  it('shows the kernel estimate, with its basis on the cell', () => {
    expect(col('countEstimated').get(row)).toBe(120);
    expect(col('countEstimated').basis!(row)).toContain('120 tubes estimated');
    expect(col('holes').get(row)).toBe(240);
  });

  it('refuses a cleared required number', () => {
    expect(validateCell(col('pitch'), col('pitch').set!(row, null), [row])).toBe('Must be more than 0.');
  });

  it('shows kernel diagnostics on their cell', () => {
    const kernel = new Map([[':pitch', 'The pitch must exceed the tube OD.']]);
    const c = tubesColumns({ ...common, tubeSpecs: [], formDefaultName: undefined, estimate: null, kernel });
    expect(
      validateCell(
        c.find((x) => x.id === 'pitch')!,
        row,
        [row],
      ),
    ).toBe('The pitch must exceed the tube OD.');
  });
});

describe('tubesheets table', () => {
  const sheets = [
    { type: 'stationary' as const, thickness: 60, od: 900 },
    { type: 'floating' as const, thickness: 55 },
  ];
  const cols = tubesheetColumns({ ...common, specs: [], formDefaultName: 'SA-516 70', kernel: none });
  const col = (id: string) => cols.find((c) => c.id === id)!;

  it('gives rows stable ids by position and strips them again', () => {
    const rows = tubesheetRows(sheets);
    expect(rows.map((r) => r.id)).toEqual(['ts-0', 'ts-1']);
    expect(tubesheetsOf(rows)).toEqual(sheets);
  });

  it('clearing the OD removes the key; a cleared thickness becomes 0 with an error', () => {
    const [first] = tubesheetRows(sheets);
    expect(col('od').set!(first!, null)).not.toHaveProperty('od');
    const cleared = col('thickness').set!(first!, null);
    expect(cleared.thickness).toBe(0);
    expect(validateCell(col('thickness'), cleared, [cleared])).toBe('Must be more than 0.');
  });

  it('keeps a cladding it does not edit', () => {
    const clad = { id: 'c', elementIds: [], thickness: 3 };
    const [row] = tubesheetRows([{ type: 'fixed', thickness: 50, cladding: clad }]);
    expect(col('thickness').set!(row!, 70).cladding).toEqual(clad);
  });
});

describe('baffles table', () => {
  const cols = bafflesColumns({ ...common, specs: [], formDefaultName: undefined, kernel: none });
  const col = (id: string) => cols.find((c) => c.id === id)!;
  const row = bafflesRow(body().baffles);

  it('shows the cut as a percentage and stores a fraction', () => {
    expect(formatCell(col('cutPct'), row)).toBe('25');
    expect(parseCell(col('cutPct'), '30 %', row)).toEqual({ ok: true, value: 0.3 });
    expect(col('cutPct').set!(row, 0.3)).toMatchObject({ cutPct: 0.3 });
    expect(bafflesOf(row)).toEqual(body().baffles);
  });

  it('a support plate has no cut: switching to it drops the cut, and a typed one is refused', () => {
    const support = col('type').set!(row, 'support');
    expect(support).not.toHaveProperty('cutPct');
    expect(support.type).toBe('support');
    const typed = { ...support, cutPct: 0.2 };
    expect(validateCell(col('cutPct'), typed, [typed])).toBe('A support plate has no cut; clear it.');
  });

  it('refuses a cut of 50 % or more', () => {
    const wide = { ...row, cutPct: 0.5 };
    expect(validateCell(col('cutPct'), wide, [wide])).toBe(
      'The cut must be between 0 and 50 % of the shell ID',
    );
  });
});

describe('bundle hardware table', () => {
  const cols = hardwareColumns({ ...common, kernel: none });
  const col = (id: string) => cols.find((c) => c.id === id)!;

  it('lists the plates, rods and parts, fitted only when the body has them', () => {
    const rows = hardwareRows(body({ tieRods: { count: 4, diameter: 10, length: 6000 } }));
    expect(rows.map((r) => [r.id, r.fitted])).toEqual([
      ['tieRods', true],
      ['partitionPlates', false],
      ['impingement', false],
      ['longitudinalBaffle', false],
      ['floatingHead', false],
      ['backingRing', false],
      ['expansionJoint', false],
    ]);
    expect(rows[0]).toMatchObject({ count: 4, diameter: 10, length: 6000 });
  });

  it('seeds tie rods from the tubes and partition plates from the passes and the shell', () => {
    const seeded = seedHardware(seedHardware(body(), 'tieRods'), 'partitionPlates');
    expect(seeded.tieRods).toEqual({ count: 4, diameter: 10, length: 6000 });
    // 2 passes → 1 partition plate; height = shell ID 800; no channel before the shell → 300 mm; t 10.
    expect(seeded.partitionPlates).toEqual({ count: 1, height: 800, length: 300, thickness: 10 });
  });

  it('seeds the impingement plate no wider than half the shell ID', () => {
    // min(300, 800 / 2) = 300; on a 500 mm shell min(300, 250) = 250.
    expect(seedHardware(body(), 'impingement').impingement).toMatchObject({ width: 300, length: 300 });
    const small = body({
      elements: [{ id: 's', type: 'shell', diameterBasis: 'ID', diameter: 500, thickness: 8, length: 3000 }],
    });
    expect(seedHardware(small, 'impingement').impingement).toMatchObject({ width: 250, length: 250 });
  });

  it('keeps an item that is already entered', () => {
    const b = body({ tieRods: { count: 6, diameter: 12, length: 5000 } });
    expect(seedHardware(b, 'tieRods')).toBe(b);
  });

  it('unticking removes the item; editing a used field writes it back', () => {
    const b = seedHardware(body(), 'tieRods');
    const [rods] = hardwareRows(b);
    expect(withHardwareRow(b, { ...rods!, fitted: false })).not.toHaveProperty('tieRods');
    const edited = col('count').set!(rods!, 8);
    expect(withHardwareRow(b, edited).tieRods).toEqual({ count: 8, diameter: 10, length: 6000 });
  });

  it('refuses a dimension the item does not use and a missing one it needs', () => {
    const b = seedHardware(body(), 'tieRods');
    const [rods] = hardwareRows(b);
    const wide = { ...rods!, width: 100 };
    expect(validateCell(col('width'), wide, [wide])).toBe('A tie rods has no width; clear it.');
    const noLength = { ...rods!, length: undefined } as never;
    delete (noLength as { length?: number }).length;
    expect(validateCell(col('length'), noLength, [noLength])).toBe('Must be more than 0.');
  });

  it('a value on an unfitted row is refused', () => {
    const [rods] = hardwareRows(body());
    const typed = { ...rods!, count: 4 };
    expect(validateCell(col('count'), typed, [typed])).toBe('Tick Fitted first, or clear this cell.');
  });
});

describe('bundle parts', () => {
  const versions: Record<string, string> = {
    'builtin.floating-head-cover': '1.2.0',
    'builtin.backing-ring': '1.1.0',
    'builtin.expansion-joint': '1.0.0',
  };
  const pv = (id: string) => versions[id];
  const cols = hardwareColumns({ ...common, kernel: none });
  const count = cols.find((c) => c.id === 'count')!;

  it('shows a part as a fitted row with its quantity', () => {
    const b = body({ backingRing: { partId: 'builtin.backing-ring', partVersion: '1.1.0', qty: 2 } });
    expect(hardwareRows(b).find((r) => r.id === 'backingRing')).toEqual({
      id: 'backingRing',
      fitted: true,
      count: 2,
    });
  });

  it('ticking Fitted places the built-in part at the loaded version, quantity 1', () => {
    expect(seedHardware(body(), 'expansionJoint', pv).expansionJoint).toEqual({
      partId: 'builtin.expansion-joint',
      partVersion: '1.0.0',
      qty: 1,
    });
  });

  it('is left unchanged when the environment has no such part', () => {
    const b = body();
    expect(seedHardware(b, 'floatingHead', () => undefined)).toBe(b);
  });

  it('editing the quantity keeps the part id, version and inputs', () => {
    const part = { partId: 'builtin.backing-ring', partVersion: '1.1.0', qty: 1, inputValues: { t: 20 } };
    const b = body({ backingRing: part });
    const [row] = hardwareRows(b).filter((r) => r.id === 'backingRing');
    expect(withHardwareRow(b, count.set!(row!, 3) as never, pv).backingRing).toEqual({ ...part, qty: 3 });
  });

  it('refuses a dimension on a part', () => {
    const [row] = hardwareRows(
      body({ expansionJoint: { partId: 'builtin.expansion-joint', partVersion: '1.0.0', qty: 1 } }),
    ).filter((r) => r.id === 'expansionJoint');
    const typed = { ...row!, length: 100 };
    expect(
      validateCell(
        cols.find((c) => c.id === 'length')!,
        typed,
        [typed],
      ),
    ).toBe('A expansion joint has no length; clear it.');
  });

  it('apply TEMA defaults swaps the parts for those the type implies and keeps the expansion joint', () => {
    const joint = { partId: 'builtin.expansion-joint', partVersion: '1.0.0', qty: 1 };
    const withS = body({
      tema: { front: 'A', shell: 'E', rear: 'S' },
      expansionJoint: joint,
      floatingHead: { partId: 'x', partVersion: '1.0.0', qty: 1 },
    });
    const s = applyTemaDefaults(withS, ids(), pv);
    if (!s.ok) throw new Error('expected ok');
    expect(s.body.floatingHead).toEqual({
      partId: 'builtin.floating-head-cover',
      partVersion: '1.2.0',
      qty: 1,
    });
    expect(s.body.backingRing).toMatchObject({ partId: 'builtin.backing-ring' });
    expect(s.body.expansionJoint).toEqual(joint);
    // Back to U: S's parts go.
    const u = applyTemaDefaults({ ...s.body, tema: { front: 'A', shell: 'E', rear: 'U' } }, ids(), pv);
    if (!u.ok) throw new Error('expected ok');
    expect(u.body).not.toHaveProperty('floatingHead');
    expect(u.body).not.toHaveProperty('backingRing');
    // T: the cover only.
    const t = applyTemaDefaults({ ...s.body, tema: { front: 'A', shell: 'E', rear: 'T' } }, ids(), pv);
    if (!t.ok) throw new Error('expected ok');
    expect(t.body.floatingHead).toBeDefined();
    expect(t.body).not.toHaveProperty('backingRing');
  });
});

describe('exchanger quick-start', () => {
  const VERSIONS: Record<string, string> = {
    'builtin.floating-head-cover': '1.0.0',
    'builtin.backing-ring': '1.0.0',
  };
  const ctx = () => ({
    newId: ids(),
    subCategoryId: '0190a1b2-0000-7000-8000-00000000aaaa',
    partVersion: (id: string) => VERSIONS[id],
  });
  const input = { ...defaultExchangerQuickStart('E-101') };

  it('the default form is valid', () => {
    expect(validateExchangerQuickStart(input)).toEqual({});
  });

  it('builds a BEU exchanger the model accepts', () => {
    const eq = exchangerQuickStartEquipment(input, ctx());
    expect(EquipmentSchema.safeParse(eq).success).toBe(true);
    expect(eq).toMatchObject({ tag: 'E-101', type: 'exchanger' });
    if (eq.body.kind !== 'exchanger') throw new Error('expected an exchanger');
    expect(eq.body.tema).toEqual({ front: 'B', shell: 'E', rear: 'U' });
    expect(eq.body.elements.map((e) => e.type)).toEqual(['head-ellip', 'spool', 'shell', 'head-ellip']);
    expect(firstShell(eq.body.elements)).toEqual({ id: 600, thickness: 10, length: 6000 });
    expect(eq.body.tubes).toMatchObject({ od: 19.05, pitch: 25, passes: 2, uTube: true, layoutDeg: 30 });
    expect(eq.body.tubesheets).toEqual([{ type: 'stationary', thickness: DEFAULT_TUBESHEET_THICKNESS_MM }]);
    // Baffle spacing = 0.5 × shell ID = 300.
    expect(eq.body.baffles).toMatchObject({ type: 'single', cutPct: 0.25, spacing: 300 });
  });

  it('AES gets two tubesheets and straight tubes; F gets a longitudinal baffle', () => {
    const aes = exchangerQuickStartEquipment({ ...input, front: 'A', rear: 'S' }, ctx());
    if (aes.body.kind !== 'exchanger') throw new Error('expected an exchanger');
    expect(aes.body.tubesheets.map((s) => s.type)).toEqual(['stationary', 'floating']);
    expect(aes.body.tubes.uTube).toBe(false);
    // Rear S brings the floating head cover and the split backing ring (ADR-0057).
    expect(aes.body.floatingHead).toEqual({
      partId: 'builtin.floating-head-cover',
      partVersion: '1.0.0',
      qty: 1,
    });
    expect(aes.body.backingRing).toEqual({ partId: 'builtin.backing-ring', partVersion: '1.0.0', qty: 1 });
    expect(aes.body.expansionJoint).toBeUndefined();
    const f = exchangerQuickStartEquipment({ ...input, shell: 'F' }, ctx());
    if (f.body.kind !== 'exchanger') throw new Error('expected an exchanger');
    expect(f.body.longitudinalBaffle).toMatchObject({ length: 6000, height: 600 });
  });

  it('names what cannot be built', () => {
    expect(validateExchangerQuickStart({ ...input, tag: ' ' }).tag).toBeDefined();
    expect(validateExchangerQuickStart({ ...input, pitch: 19.05 }).pitch).toBe(
      'The pitch must exceed the tube OD',
    );
    expect(validateExchangerQuickStart({ ...input, shell: 'Z' }).shell).toBeDefined();
    // U-tubes need an even number of passes.
    expect(validateExchangerQuickStart({ ...input, passes: 3 }).passes).toBeDefined();
    expect(validateExchangerQuickStart({ ...input, rear: 'S', passes: 3 }).passes).toBeUndefined();
    expect(validateExchangerQuickStart({ ...input, passes: 0 }).passes).toBeDefined();
    expect(validateExchangerQuickStart({ ...input, tubeLength: 80 }).tubeLength).toBeDefined();
  });
});
