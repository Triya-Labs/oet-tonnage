// Line positions and the centre of gravity per bucket (docs/KERNEL.md §16.14, ADR-0111). Expected values are
// derived by hand in the comments (mm, kg).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUCKETS,
  buildDatasetIndex,
  centreOfGravity,
  createEvaluationContext,
  createPositioner,
  evaluateEquipment,
  tankSketch,
  type Element,
  type Equipment,
  type EvaluatedLine,
  type LinePosition,
  type ProjectDoc,
} from '../../src/index';
import { equipment, project, settings, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

function close(actual: number | undefined, expected: number, abs = 1e-6): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected)).toBeLessThan(abs);
}

const ALL = Object.fromEntries(BUCKETS.map((b) => [b, true])) as EvaluatedLine['buckets'];
function line(id: string, kg: number, pct: number, position?: LinePosition, buckets = ALL): EvaluatedLine {
  return {
    id,
    source: 'custom',
    sourceId: uid('e0'),
    label: id,
    category: 'loose',
    primitives: [],
    flags: {},
    finishedKg: kg,
    basis: '',
    provenance: [],
    buckets,
    allowancePct: pct,
    ...(position && { position }),
  };
}

describe('centreOfGravity: weighted by line totals, per bucket', () => {
  // A 100 kg + 10 % at 1000; B 50 kg at 4000, 200 towards 0°; C 30 kg with no position; D 200 kg operating only at 2000.
  const opOnly = { ...ALL, fabrication: false, empty: false, shopHydro: false, siteHydro: false };
  const lines = [
    line('A', 100, 0.1, { axialMm: 1000 }),
    line('B', 50, 0, { axialMm: 4000, offsetMm: [200, 0] }),
    line('C', 30, 0),
    line('D', 200, 0, { axialMm: 2000 }, opOnly),
  ];
  const cg = centreOfGravity(lines, { orientation: 'horizontal' });

  it('fabrication: (110 × 1000 + 50 × 4000) / 160 = 1937.5, offset 50 × 200 / 160 = 62.5; placed 160 of 190 kg', () => {
    const f = cg.buckets.fabrication!;
    close(f.axialMm, 1937.5);
    close(f.offsetMm[0], 62.5);
    close(f.offsetMm[1], 0);
    close(f.placedKg, 160);
    close(f.totalKg, 190);
  });

  it('operating adds D: (110000 + 200000 + 200 × 2000) / 360 = 1972.222, offset 10000 / 360 = 27.778', () => {
    const o = cg.buckets.operating!;
    close(o.axialMm, 710000 / 360);
    close(o.offsetMm[0], 10000 / 360);
    close(o.totalKg, 390);
  });

  it('lists the unplaced lines and keeps the frame', () => {
    expect(cg.unplacedLineIds).toEqual(['C']);
    expect(cg.orientation).toBe('horizontal');
    expect(cg.baseMm).toBeUndefined();
  });

  it('leaves out a bucket with nothing placed', () => {
    expect(centreOfGravity([line('C', 30, 0)], { orientation: 'vertical', baseMm: -5 })).toEqual({
      orientation: 'vertical',
      baseMm: -5,
      buckets: {},
      unplacedLineIds: ['C'],
    });
  });
});

// ── Positions (createPositioner) ───────────────────────────────────────────────────────────────────────────
const el = (id: string, e: Omit<Element, 'id'>): Element => ({ id: uid(id), ...e });
const ellip = (id: string): Element =>
  el(id, { type: 'head-ellip', diameterBasis: 'ID', diameter: 1000, thickness: 10, straightFlange: 0 });
const SHELL = uid('b2');

function column(patch: Partial<Equipment> = {}): Equipment {
  // Skirt OD 1020 × 10 × 2000 below the bottom TL; 2:1 heads ID 1000 × 10, no straight flange; shell 0 … 3000.
  return equipment({
    id: uid('e0'),
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        el('b0', { type: 'skirt', diameterBasis: 'OD', diameter: 1020, thickness: 10, length: 2000 }),
        ellip('b1'),
        { id: SHELL, type: 'shell', diameterBasis: 'ID', diameter: 1000, thickness: 10, length: 3000 },
        ellip('b3'),
      ],
    },
    ...patch,
  });
}

const nozzle = (id: string, extra: Partial<Equipment['nozzles'][number]>): Equipment['nozzles'][number] => ({
  id: uid(id),
  mark: id,
  qty: 1,
  nps: 4,
  cls: 150,
  flangeType: 'WN',
  schedule: '40',
  blind: false,
  davit: false,
  ...extra,
});

describe('createPositioner — vertical vessel', () => {
  const eq = column({
    nozzles: [nozzle('a1', { elevation: 2000, orientationDeg: 90, projection: 200 }), nozzle('a2', {})],
    internals: [
      {
        id: uid('c1'),
        kind: 'trays',
        trayType: 'valve',
        bottomElevation: 500,
        topElevation: 2500,
        spacing: 500,
      },
    ],
    platforms: [
      {
        id: uid('f1'),
        elevation: 2500,
        spanDeg: 360,
        width: 1000,
        presetId: 'GRATING',
        ladder: { height: 2000 },
      },
    ],
    insulation: [
      {
        id: uid('d1'),
        elementIds: [],
        kind: 'hot',
        thickness: 50,
        density: 100,
        claddingKgPerM2: 5,
        extraPct: 0,
      },
    ],
    attachments: [
      { id: uid('f2'), loose: { description: 'Agitator', kg: 100, bucket: 'empty' } },
      { id: uid('f3'), part: { partId: 'lug', partVersion: '1.0.0', qty: 1, elevation: 2800 } },
    ],
  });
  const p = createPositioner(eq, settings())!;
  const pos = (
    source: EvaluatedLine['source'],
    sourceId: string,
    id = `${sourceId}:x`,
    prims: { id: string; finishedKg: number }[] = [],
  ) => p.position({ id, source, sourceId }, {}, prims);

  it('elements at their surface centroid: the skirt mid-length (−2000 … 0 → −1000), the shell 1500', () => {
    close(pos('elements', uid('b0'))?.axialMm, -1000);
    close(pos('elements', SHELL)?.axialMm, 1500);
  });

  it('the two heads mirror each other about 1500', () => {
    const a = pos('elements', uid('b1'))!.axialMm;
    const b = pos('elements', uid('b3'))!.axialMm;
    close((a + b) / 2, 1500, 1e-9);
    expect(a).toBeLessThan(0);
  });

  it('a nozzle at its elevation, towards its orientation at the shell OD + half the projection: 90° → [0, 510 + 100]', () => {
    const n = pos('nozzles', uid('a1'))!;
    close(n.axialMm, 2000);
    close(n.offsetMm![0], 0, 1e-9);
    close(n.offsetMm![1], 610, 1e-9);
  });

  it('a nozzle with neither: the middle of its host (the first shell), on the axis', () => {
    expect(pos('nozzles', uid('a2'))).toEqual({ axialMm: 1500 });
  });

  it('trays mid-span (500 + 2500)/2 = 1500; insulation over every element but the skirt, by area: symmetric → 1500', () => {
    close(pos('internals', uid('c1'))?.axialMm, 1500);
    close(pos('insulation', uid('d1'))?.axialMm, 1500, 1e-6);
  });

  it('a platform with a 2000 ladder: grating 300 kg at 2500, ladder 100 kg at 1500 → (750000 + 150000) / 400 = 2250', () => {
    const id = `${uid('f1')}:platform`;
    const z = pos('platforms', uid('f1'), id, [
      { id: `${id}:grating`, finishedKg: 300 },
      { id: `${id}:ladder`, finishedKg: 100 },
    ])?.axialMm;
    close(z, 2250);
  });

  it('a part at its elevation; a loose attachment has no position', () => {
    expect(pos('attachments', uid('f3'))).toEqual({ axialMm: 2800 });
    expect(pos('attachments', uid('f2'))).toBeUndefined();
  });

  it('a builder position wins; the frame is vertical with the skirt bottom as base', () => {
    expect(
      p.position({ id: 'x', source: 'custom', sourceId: 'x' }, { position: { axialMm: 7 } }, []),
    ).toEqual({
      axialMm: 7,
    });
    expect(p.frame).toEqual({ orientation: 'vertical', baseMm: -2000 });
  });
});

describe('createPositioner — built-in supports', () => {
  it('legs hang from the bottom TL: L 1500 → mass at −750, base −1500', () => {
    const eq = column({
      supports: [{ id: uid('s1'), part: { partId: 'builtin.leg-set', partVersion: '1.0.0', qty: 1 } }],
    });
    eq.body = {
      ...eq.body,
      elements: (eq.body as { elements: Element[] }).elements.slice(1),
    } as Equipment['body'];
    const p = createPositioner(eq, settings())!;
    expect(p.position({ id: 'l', source: 'supports', sourceId: uid('s1') }, {}, [])).toEqual({
      axialMm: -750,
    });
    expect(p.frame.baseMm).toBe(-1500);
  });

  it('two saddles on a horizontal drum: midway between the tangent lines (0, 3000 → 1500), the shell OD radius below', () => {
    const eq = column({
      supports: [
        {
          id: uid('s1'),
          part: { partId: 'builtin.saddle-set', partVersion: '1.0.0', qty: 1, elevation: 500 },
        },
      ],
    });
    eq.body = {
      kind: 'vessel',
      orientation: 'horizontal',
      elements: (eq.body as { elements: Element[] }).elements.slice(1),
    };
    const p = createPositioner(eq, settings())!;
    // Tangent lines 0 and 3000; shell OD 1020 → radius 510; 0° is up, so [−510, 0].
    expect(p.position({ id: 'l', source: 'supports', sourceId: uid('s1') }, {}, [])).toEqual({
      axialMm: 1500,
      offsetMm: [-510, 0],
    });
    expect(p.frame).toEqual({ orientation: 'horizontal' });
  });

  it('a ring girder from its elevation up h + 2·t_r: 5000 + (400 + 40)/2 = 5220', () => {
    const eq = column({
      supports: [
        {
          id: uid('s1'),
          part: {
            partId: 'builtin.ring-girder',
            partVersion: '1.0.0',
            qty: 1,
            elevation: 5000,
            inputValues: { h: 400 },
          },
        },
      ],
    });
    const p = createPositioner(eq, settings())!;
    expect(p.position({ id: 'l', source: 'supports', sourceId: uid('s1') }, {}, [])).toEqual({
      axialMm: 5220,
    });
  });

  it('a custom body has no positioner', () => {
    expect(createPositioner(equipment({ id: uid('e9') }), settings())).toBeUndefined();
  });
});

const caseDoc = (slug: string): ProjectDoc =>
  JSON.parse(readFileSync(new URL(`../../../../reference-cases/${slug}/case.json`, import.meta.url), 'utf8'));

describe('createPositioner — exchanger bundle (exchanger-aes stack)', () => {
  // Flat head (front cover) at the datum, front channel 0 … 500, shell 500 … 6300, rear spool 6300 … 6800, head.
  const doc = caseDoc('exchanger-aes');
  const eq = doc.equipment[0]!;
  const p = createPositioner(eq, doc.settings)!;
  const at = (suffix: string) =>
    p.position({ id: `${eq.id}:${suffix}`, source: 'elements', sourceId: eq.id }, {}, []);

  it('tubes, baffles and tie rods mid shell side: (500 + 6300)/2 = 3400', () => {
    for (const s of ['tubes', 'baffles', 'tie-rods']) expect(at(s)).toEqual({ axialMm: 3400 });
  });

  it('the stationary tubesheet at the shell start (500), the floating one, its cover and ring at the shell end (6300)', () => {
    expect(at('tubesheet-0')).toEqual({ axialMm: 500 });
    for (const s of ['tubesheet-1', 'floating-head-cover', 'backing-ring'])
      expect(at(s)).toEqual({ axialMm: 6300 });
  });

  it('pass partitions mid front channel: flat head −30 … spool end 500 → 235', () => {
    expect(at('partition-plates')).toEqual({ axialMm: 235 });
  });
});

describe('createPositioner — tank (tank-api650-cone)', () => {
  const doc = caseDoc('tank-api650-cone');
  const eq = doc.equipment[0]!;
  const p = createPositioner(eq, doc.settings)!;
  const at = (suffix: string) =>
    p.position({ id: `${eq.id}:${suffix}`, source: 'elements', sourceId: eq.id }, {}, [])!;
  const sk = tankSketch(eq.body as Extract<Equipment['body'], { kind: 'tank' }>);

  it('courses at mid-height', () => {
    const c = sk.courses[1]!;
    close(at('course:1').axialMm, (c.bottomMm + c.topMm) / 2);
  });

  it('the cone roof plate at a third of its rise over the shell top (a cone surface centroid, Δz·(R + 0)/(3R))', () => {
    close(at('roof:plate').axialMm, sk.shellHeightMm + sk.roof.riseMm / 3, 1e-6);
  });

  it('the stairway at half its height; the frame base is the bottom plate', () => {
    close(at('stairs').axialMm, sk.stairs!.heightMm / 2);
    close(p.frame.baseMm!, -sk.bottom.sketchThicknessMm);
  });
});

// ── Through the pipeline ────────────────────────────────────────────────────────────────────────────────────
describe('evaluateEquipment: CG per bucket', () => {
  // Vertical shell ID 1000 × 10 × 3000 (no heads, no liquid compartment beyond the open shell), CS 7850 kg/m³,
  // a loose 100 kg agitator (no position) booked to empty; maturity preliminary → 10 % on steel and loose items.
  const eq = equipment({
    id: uid('e0'),
    type: 'vessel-vertical',
    body: {
      kind: 'vessel',
      orientation: 'vertical',
      elements: [
        { id: SHELL, type: 'shell', diameterBasis: 'ID', diameter: 1000, thickness: 10, length: 3000 },
      ],
    },
    attachments: [{ id: uid('f2'), loose: { description: 'Agitator', kg: 100, bucket: 'empty' } }],
    hydrotest: { shopFill: 'full', siteFill: 'full' },
  });
  const doc = project([eq]);
  const ctx = createEvaluationContext(doc, {
    materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0' },
    datasets: buildDatasetIndex([]).index,
  });
  const { result } = evaluateEquipment(ctx, eq);
  const cg = result.cg!;

  it('places the shell at 1500 and the test water at the middle of the open shell, 1500', () => {
    expect(result.lines.find((l) => l.sourceId === SHELL)?.position).toEqual({ axialMm: 1500 });
    close(cg.buckets.shopHydro!.axialMm, 1500, 1e-6);
    close(cg.buckets.fabrication!.axialMm, 1500, 1e-9);
  });

  it('leaves the loose agitator out and says how much of each bucket the CG covers', () => {
    expect(cg.unplacedLineIds).toEqual([`${uid('f2')}:loose`]);
    // Empty: shell 3000 × π × 1.010 × 0.010 × 7850 × 1.10 placed; the agitator 100 × 1.10 = 110 kg is not.
    const e = cg.buckets.empty!;
    close(e.totalKg - e.placedKg, 110, 1e-9);
    close(e.placedKg, result.weights.fabrication.total, 1e-9);
  });

  it('is deterministic', () => {
    expect(evaluateEquipment(ctx, eq).result.cg).toEqual(cg);
  });
});
