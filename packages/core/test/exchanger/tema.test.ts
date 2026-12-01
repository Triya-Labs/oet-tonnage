// TEMA type (docs/PRD.md §9.1, docs/KERNEL.md §6, ADR-0055): letters, what each rear head implies, the
// default element stack and the body checks. Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  DEFAULT_TEMA_STACK,
  TEMA_FRONT,
  TEMA_NAMES,
  TEMA_REAR,
  TEMA_SHELL,
  elementStackBodyBuilder,
  parseTema,
  temaConfig,
  temaDefaultStack,
  temaDefaultTubesheets,
  temaDiagnostics,
  type Element,
  type ExchangerBody,
} from '../../src/index';
import { equipment, settings, uid } from '../fixtures/evaluate';

const tema = (s: string) => ({ front: s[0]!, shell: s[1]!, rear: s[2]! });

/** Element ids e1, e2, … in creation order. */
function ids() {
  let n = 0;
  return () => uid(`e${++n}`);
}

/** The stack without ids, for comparison. */
const shape = (els: Element[]) => els.map(({ id: _id, ...rest }) => rest);

function body(letters: string, patch: Partial<ExchangerBody> = {}): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [
      { id: uid('e1'), type: 'shell', diameterBasis: 'ID', diameter: 1000, thickness: 10, length: 6000 },
    ],
    tema: tema(letters),
    tubes: {
      od: 19.05,
      wall: 2.11,
      wallBasis: 'mm',
      length: 6000,
      pitch: 25.4,
      layoutDeg: 30,
      passes: 2,
      uTube: letters[2] === 'U',
    },
    tubesheets: [],
    baffles: { type: 'single', thickness: 6 },
    ...patch,
  };
}

describe('TEMA letters', () => {
  it('lists the TEMA RCB Figure N-1.2 letters with a name for each', () => {
    expect(TEMA_FRONT).toEqual(['A', 'B', 'C', 'N', 'D']);
    expect(TEMA_SHELL).toEqual(['E', 'F', 'G', 'H', 'J', 'K', 'X']);
    expect(TEMA_REAR).toEqual(['L', 'M', 'N', 'P', 'S', 'T', 'U', 'W']);
    for (const l of TEMA_FRONT) expect(TEMA_NAMES.front[l]).toBeTruthy();
    for (const l of TEMA_SHELL) expect(TEMA_NAMES.shell[l]).toBeTruthy();
    for (const l of TEMA_REAR) expect(TEMA_NAMES.rear[l]).toBeTruthy();
  });

  it('trims and upper-cases; anything else is undefined', () => {
    expect(parseTema({ front: ' b', shell: 'e ', rear: 'u' })).toEqual({ front: 'B', shell: 'E', rear: 'U' });
    expect(parseTema({ front: 'Q', shell: 'EE', rear: '' })).toEqual({
      front: undefined,
      shell: undefined,
      rear: undefined,
    });
  });
});

describe('temaConfig', () => {
  it('AES: split-ring floating head → stationary + floating tubesheets, cover and backing ring', () => {
    expect(temaConfig(tema('AES'))).toEqual({
      designation: 'AES',
      bundle: 'floating',
      tubesheets: ['stationary', 'floating'],
      floatingHeadCover: true,
      backingRing: true,
      expansionJointApplicable: false,
      longitudinalBaffle: false,
      kettle: false,
      otlKey: 'SPLIT-RING',
    });
  });

  it('BEM, AEL, NEN: fixed tubesheets → two fixed, expansion joint applicable, FIXED OTL', () => {
    for (const t of ['BEM', 'AEL', 'NEN']) {
      expect(temaConfig(tema(t))).toMatchObject({
        designation: t,
        bundle: 'fixed',
        tubesheets: ['fixed', 'fixed'],
        floatingHeadCover: false,
        backingRing: false,
        expansionJointApplicable: true,
        otlKey: 'FIXED',
      });
    }
  });

  it('BEU: one stationary tubesheet, U-TUBE OTL', () => {
    expect(temaConfig(tema('BEU'))).toMatchObject({
      bundle: 'u-tube',
      tubesheets: ['stationary'],
      floatingHeadCover: false,
      expansionJointApplicable: false,
      otlKey: 'U-TUBE',
    });
  });

  it('T is pull-through (cover, no backing ring); P and W have no internal cover', () => {
    expect(temaConfig(tema('AFT'))).toMatchObject({
      floatingHeadCover: true,
      backingRing: false,
      longitudinalBaffle: true,
      otlKey: 'PULL-THROUGH',
    });
    expect(temaConfig(tema('AEP'))).toMatchObject({
      bundle: 'floating',
      tubesheets: ['stationary', 'floating'],
      floatingHeadCover: false,
      otlKey: 'OUTSIDE-PACKED',
    });
    expect(temaConfig(tema('AEW'))).toMatchObject({ floatingHeadCover: false, otlKey: 'EXTERNALLY-SEALED' });
  });

  it('F, G, H have a longitudinal baffle; J, X and E none; K is a kettle', () => {
    const lb = (s: string) => temaConfig(tema(`A${s}U`))!.longitudinalBaffle;
    expect(['E', 'F', 'G', 'H', 'J', 'K', 'X'].map(lb)).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(temaConfig(tema('AKT'))!.kettle).toBe(true);
  });

  it('an unknown shell or rear letter gives no config; an unknown front still does', () => {
    expect(temaConfig(tema('AEQ'))).toBeUndefined();
    expect(temaConfig(tema('AQU'))).toBeUndefined();
    expect(temaConfig(tema('ZEU'))).toMatchObject({ designation: 'ZEU', bundle: 'u-tube' });
  });

  it('default tubesheets follow the rear head', () => {
    expect(temaDefaultTubesheets(tema('AES'), 50)).toEqual([
      { type: 'stationary', thickness: 50 },
      { type: 'floating', thickness: 50 },
    ]);
    expect(temaDefaultTubesheets(tema('BEM'), 40)).toEqual([
      { type: 'fixed', thickness: 40 },
      { type: 'fixed', thickness: 40 },
    ]);
    expect(temaDefaultTubesheets(tema('BEU'), 60)).toEqual([{ type: 'stationary', thickness: 60 }]);
    expect(temaDefaultTubesheets(tema('BEQ'), 60)).toEqual([]);
  });
});

describe('temaDefaultStack', () => {
  it('has the documented seeds', () => {
    expect(DEFAULT_TEMA_STACK).toEqual({
      channelLengthFactor: 0.5,
      minChannelLengthMm: 300,
      straightFlangeMm: 50,
      flatCoverThicknessFactor: 3,
      kettleDiameterFactor: 1.5,
      kettleConeHalfAngleDeg: 30,
    });
  });

  it('BEU 1000 ID × 10 × 6000: bonnet, channel, shell, 2:1 shell-cover head', () => {
    // Channel L = max(300, 0.5 × 1000) = 500; 2:1 heads t = 10, sf = 50.
    const s = temaDefaultStack(
      { tema: tema('BEU'), shellId: 1000, shellThickness: 10, shellLength: 6000 },
      ids(),
    );
    expect(s.diagnostics).toEqual([]);
    expect(s.roles).toEqual(['front-cover', 'front-channel', 'shell', 'rear-cover']);
    expect(s.elements.map((e) => e.id)).toEqual([uid('e1'), uid('e2'), uid('e3'), uid('e4')]);
    expect(shape(s.elements)).toEqual([
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 1000, thickness: 10, straightFlange: 50 },
      { type: 'spool', diameterBasis: 'ID', diameter: 1000, thickness: 10, length: 500 },
      { type: 'shell', diameterBasis: 'ID', diameter: 1000, thickness: 10, length: 6000 },
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 1000, thickness: 10, straightFlange: 50 },
    ]);
  });

  it('AES 600 × 8 × 4800: flat cover, channel, shell, shell cover + 2:1 head', () => {
    // L = max(300, 0.5 × 600 = 300) = 300; flat cover t = 3 × 8 = 24.
    const s = temaDefaultStack(
      { tema: tema('AES'), shellId: 600, shellThickness: 8, shellLength: 4800 },
      ids(),
    );
    expect(s.roles).toEqual(['front-cover', 'front-channel', 'shell', 'shell-cover', 'rear-cover']);
    expect(shape(s.elements)).toEqual([
      { type: 'head-flat', diameterBasis: 'ID', diameter: 600, thickness: 24 },
      { type: 'spool', diameterBasis: 'ID', diameter: 600, thickness: 8, length: 300 },
      { type: 'shell', diameterBasis: 'ID', diameter: 600, thickness: 8, length: 4800 },
      { type: 'spool', diameterBasis: 'ID', diameter: 600, thickness: 8, length: 300 },
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 600, thickness: 8, straightFlange: 50 },
    ]);
  });

  it('NEN with entered channel length, cover thickness and a small shell: channels and flat covers both ends', () => {
    // 0.5 × 400 = 200 < 300 would give 300; the entered 250 wins. Cover 40 entered.
    const s = temaDefaultStack(
      {
        tema: tema('NEN'),
        shellId: 400,
        shellThickness: 6,
        shellLength: 3000,
        channelLength: 250,
        coverThickness: 40,
      },
      ids(),
    );
    expect(s.roles).toEqual(['front-cover', 'front-channel', 'shell', 'rear-channel', 'rear-cover']);
    expect(shape(s.elements)).toEqual([
      { type: 'head-flat', diameterBasis: 'ID', diameter: 400, thickness: 40 },
      { type: 'spool', diameterBasis: 'ID', diameter: 400, thickness: 6, length: 250 },
      { type: 'shell', diameterBasis: 'ID', diameter: 400, thickness: 6, length: 3000 },
      { type: 'spool', diameterBasis: 'ID', diameter: 400, thickness: 6, length: 250 },
      { type: 'head-flat', diameterBasis: 'ID', diameter: 400, thickness: 40 },
    ]);
  });

  it('minimum channel length: 0.5 × 400 = 200 → 300', () => {
    const s = temaDefaultStack(
      { tema: tema('BEM'), shellId: 400, shellThickness: 6, shellLength: 3000 },
      ids(),
    );
    // M rear: channel + 2:1 bonnet head.
    expect(s.roles).toEqual(['front-cover', 'front-channel', 'shell', 'rear-channel', 'rear-cover']);
    expect(s.elements[1]!.length).toBe(300);
    expect(s.elements[3]).toMatchObject({ type: 'spool', length: 300 });
    expect(s.elements[4]).toMatchObject({ type: 'head-ellip', straightFlange: 50 });
  });

  it('rear L, N, W end in a flat cover; M, P in a 2:1 head; front A, C, N, D a flat cover; B a 2:1 head', () => {
    const last = (t: string) =>
      temaDefaultStack(
        { tema: tema(t), shellId: 1000, shellThickness: 10, shellLength: 5000 },
        ids(),
      ).elements.at(-1)!.type;
    expect(['L', 'N', 'W', 'M', 'P', 'S', 'T', 'U'].map((r) => last(`AE${r}`))).toEqual([
      'head-flat',
      'head-flat',
      'head-flat',
      'head-ellip',
      'head-ellip',
      'head-ellip',
      'head-ellip',
      'head-ellip',
    ]);
    const first = (f: string) =>
      temaDefaultStack({ tema: tema(`${f}EU`), shellId: 1000, shellThickness: 10, shellLength: 5000 }, ids())
        .elements[0]!.type;
    expect(['A', 'C', 'N', 'D', 'B'].map(first)).toEqual([
      'head-flat',
      'head-flat',
      'head-flat',
      'head-flat',
      'head-ellip',
    ]);
  });

  it('AKT 800 × 12 × 7000: port shell, 30° cone to 1.5 × ID, kettle shell, shell cover on the kettle diameter', () => {
    // L = max(300, 400) = 400; Dk = 1.5 × 800 = 1200; cone = (1200 − 800)/2 / tan 30° = 200 / 0.577350 = 346.410;
    // kettle shell = 7000 − 400 − 346.410 = 6253.590. Flat cover t = 3 × 12 = 36.
    const s = temaDefaultStack(
      { tema: tema('AKT'), shellId: 800, shellThickness: 12, shellLength: 7000 },
      ids(),
    );
    expect(s.diagnostics).toEqual([]);
    expect(s.roles).toEqual([
      'front-cover',
      'front-channel',
      'shell',
      'kettle-cone',
      'kettle-shell',
      'shell-cover',
      'rear-cover',
    ]);
    const cone = 200 / Math.tan(Math.PI / 6);
    expect(cone).toBeCloseTo(346.41, 2);
    expect(shape(s.elements)).toEqual([
      { type: 'head-flat', diameterBasis: 'ID', diameter: 800, thickness: 36 },
      { type: 'spool', diameterBasis: 'ID', diameter: 800, thickness: 12, length: 400 },
      { type: 'shell', diameterBasis: 'ID', diameter: 800, thickness: 12, length: 400 },
      { type: 'cone', diameterBasis: 'ID', diameter: 800, diameter2: 1200, thickness: 12, length: cone },
      { type: 'shell', diameterBasis: 'ID', diameter: 1200, thickness: 12, length: 7000 - 400 - cone },
      { type: 'spool', diameterBasis: 'ID', diameter: 1200, thickness: 12, length: 400 },
      { type: 'head-ellip', diameterBasis: 'ID', diameter: 1200, thickness: 12, straightFlange: 50 },
    ]);
    expect(s.elements[4]!.length).toBeCloseTo(6253.59, 2);
  });

  it('a kettle with an entered kettle ID; U rear puts the 2:1 head on the kettle shell', () => {
    // Dk 1600: cone = (1600 − 800)/2 / tan 30° = 400 / 0.577350 = 692.820.
    const s = temaDefaultStack(
      { tema: tema('BKU'), shellId: 800, shellThickness: 12, shellLength: 7000, kettleId: 1600 },
      ids(),
    );
    expect(s.elements[3]!.length).toBeCloseTo(692.82, 2);
    expect(s.elements.at(-1)).toMatchObject({ type: 'head-ellip', diameter: 1600 });
  });

  it('a kettle shorter than its port shell + cone: kettle shell 0 and tema.stack-length', () => {
    // 600 − 400 − 346.41 < 0.
    const s = temaDefaultStack(
      { tema: tema('AKU'), shellId: 800, shellThickness: 12, shellLength: 600 },
      ids(),
    );
    expect(s.elements[4]).toMatchObject({ type: 'shell', diameter: 1200, length: 0 });
    expect(s.diagnostics).toEqual([
      expect.objectContaining({ severity: 'error', code: 'tema.stack-length', path: 'shellLength' }),
    ]);
  });

  it('an unknown letter leaves its part out with tema.letter-unknown', () => {
    const s = temaDefaultStack(
      { tema: tema('QEU'), shellId: 1000, shellThickness: 10, shellLength: 5000 },
      ids(),
    );
    expect(s.roles).toEqual(['shell', 'rear-cover']);
    expect(s.diagnostics).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'tema.letter-unknown', path: 'tema.front' }),
    ]);
  });

  it('is deterministic', () => {
    const input = { tema: tema('AKT'), shellId: 800, shellThickness: 12, shellLength: 7000 };
    expect(temaDefaultStack(input, ids())).toEqual(temaDefaultStack(input, ids()));
  });
});

describe('temaDiagnostics', () => {
  const EQ = uid('a0');

  it('a consistent body, or one without tubesheets yet, has none', () => {
    expect(temaDiagnostics(body('BEU'), EQ)).toEqual([]);
    expect(temaDiagnostics(body('AES', { tubesheets: temaDefaultTubesheets(tema('AES'), 50) }), EQ)).toEqual(
      [],
    );
  });

  it('tubesheets that do not match the rear head', () => {
    const d = temaDiagnostics(body('BEU', { tubesheets: temaDefaultTubesheets(tema('BEM'), 40) }), EQ);
    expect(d).toEqual([
      {
        severity: 'warning',
        code: 'tema.tubesheets-mismatch',
        message: 'TEMA rear head U has stationary tubesheets; the body has fixed + fixed.',
        sourceId: EQ,
        path: 'body.tubesheets',
      },
    ]);
    // Same count, wrong order.
    const swapped = [
      { type: 'floating' as const, thickness: 50 },
      { type: 'stationary' as const, thickness: 50 },
    ];
    expect(temaDiagnostics(body('AES', { tubesheets: swapped }), EQ).map((x) => x.code)).toEqual([
      'tema.tubesheets-mismatch',
    ]);
  });

  it('U-tubes on a non-U rear head, and straight tubes on a U rear head', () => {
    const b = body('AES');
    const u = temaDiagnostics({ ...b, tubes: { ...b.tubes, uTube: true } }, EQ);
    expect(u).toEqual([expect.objectContaining({ code: 'tema.u-tube-mismatch', path: 'body.tubes.uTube' })]);
    const c = body('BEU');
    const straight = temaDiagnostics({ ...c, tubes: { ...c.tubes, uTube: false } }, EQ);
    expect(straight.map((x) => x.code)).toEqual(['tema.u-tube-mismatch']);
  });

  it('unknown letters, and no rear checks without a rear letter', () => {
    const d = temaDiagnostics(body('XYZ', { tubesheets: [{ type: 'fixed', thickness: 10 }] }), EQ);
    expect(d.map((x) => [x.code, x.path])).toEqual([
      ['tema.letter-unknown', 'body.tema.front'],
      ['tema.letter-unknown', 'body.tema.shell'],
      ['tema.letter-unknown', 'body.tema.rear'],
    ]);
  });

  it('the element-stack body builder reports them on an exchanger', () => {
    const eq = equipment({
      id: EQ,
      type: 'exchanger',
      body: body('BEU', { tubesheets: temaDefaultTubesheets(tema('AES'), 50) }),
    });
    // No datasets: the tube count has no OTL row (dataset.*), so the tubesheet holes are not deducted.
    const datasets = createDatasetResolver(buildDatasetIndex([]).index);
    const out = elementStackBodyBuilder({ equipment: eq, settings: settings(), datasets } as Parameters<
      typeof elementStackBodyBuilder
    >[0]);
    const codes = out.diagnostics.map((x) => x.code);
    expect(codes[0]).toBe('tema.tubesheets-mismatch');
    expect(codes.filter((c) => c.startsWith('tema.'))).toEqual(['tema.tubesheets-mismatch']);
    // The fixture's baffles have neither count nor spacing (KERNEL §6.4); the bundle is otherwise fully built.
    expect(codes.at(-1)).toBe('exchanger.baffle-count-missing');
    expect(codes).not.toContain('evaluate.builder-missing');
  });
});
