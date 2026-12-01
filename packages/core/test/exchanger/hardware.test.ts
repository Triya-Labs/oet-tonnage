// Exchanger bundle hardware (docs/KERNEL.md §6.3, ADR-0057, PRD §9.1/§9.5): tie rods and spacers, pass partition
// plates, impingement plate, longitudinal baffle, and the floating head cover, backing ring and expansion joint as
// the built-in parts vendored from oet-datasets (datasets/parts/). The tube.tema rows are read from the vendored
// file; everything else is a test input. Carbon steel ρ = 7850 kg/m³, stainless 316 ρ = 8000 kg/m³ (materials
// fixture). Expected values are derived by hand in the comments.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type BundleLineKey,
  BUNDLE_PARTS,
  buildDatasetIndex,
  bundleLineId,
  createDatasetResolver,
  createEvaluationContext,
  evaluateEquipment,
  exchangerTubeDims,
  parsePart,
  temaDefaultBundleParts,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type ExchangerBody,
  type Part,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const readJson = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as unknown;
const TUBE_TEMA = readJson('tube.tema.json');
const partOf = (file: string): Part => {
  const r = parsePart(readJson(`parts/${file}.json`));
  if (!r.ok) throw new Error(`parts/${file}.json does not parse`);
  return r.part;
};
const FLOATING_HEAD = partOf('floating-head-cover');
const BACKING_RING = partOf('backing-ring');
const EXPANSION_JOINT = partOf('expansion-joint');

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([TUBE_TEMA]).index,
  parts: { builtin: [FLOATING_HEAD, BACKING_RING, EXPANSION_JOINT] },
};

const PI = Math.PI;
function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const EQ = uid('e0');
const CHANNEL = uid('c1');
const SHELL = uid('e1');

const channel: Element = {
  id: CHANNEL,
  type: 'spool',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 500,
};
const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 6000,
};

function body(letters: string, patch: Partial<ExchangerBody> = {}): ExchangerBody {
  return {
    kind: 'exchanger',
    orientation: 'horizontal',
    elements: [channel, shell],
    tema: { front: letters[0]!, shell: letters[1]!, rear: letters[2]! },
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
    baffles: { type: 'single', cutPct: 0.25, count: 9, thickness: 6 },
    ...patch,
  };
}

function run(b: ExchangerBody, patch: Partial<Equipment> = {}) {
  const eq = equipment({ id: EQ, type: 'exchanger', body: b, ...patch });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq).result;
}
type Result = ReturnType<typeof run>;
const line = (r: Result, key: BundleLineKey) => r.lines.find((l) => l.id === bundleLineId(EQ, key));
const prim = (r: Result, id: string) => r.primitives!.find((p) => p.id === id);
const codes = (r: Result) => r.diagnostics.map((d) => d.code);
const diag = (r: Result, code: string) => r.diagnostics.find((d) => d.code === code);

// ── Tie rods and spacers ─────────────────────────────────────────────────────────────────────────────
// 6 tie rods Ø12 × 5000, solid bar = tube(od 12, wall 6):
//   kg/m = π·ρ·(OD − t)·t·10⁻⁶ = π × 7850 × 6 × 6 × 10⁻⁶ = 0.2826π; per rod × 5.0 m = 1.413π; × 6 = 8.478π kg
//   (check: π/4 × 0.012² × 5.0 × 7850 = π × 1.413 ✓) = 26.634 kg.
// Spacers: the exchanger tube 19.05 × 2.11 over each rod, length 5000 − 9 baffles × 6 = 4946 mm:
//   kg/m = π × 7850 × (19.05 − 2.11) × 2.11 × 10⁻⁶ = π × 7850 × 35.7434 × 10⁻⁶ = 0.28058569π;
//   × 4.946 m = 1.38777682π; × 6 = 8.32666092π kg = 26.159 kg.
describe('bundle hardware: tie rods and spacers', () => {
  const r = run(body('AES', { tieRods: { count: 6, diameter: 12, length: 5000 } }));
  const l = line(r, 'tieRods')!;

  it('one line, welded-internal, sourced from the equipment body', () => {
    expect(l).toBeDefined();
    expect(l.id).toBe(`${EQ}:tie-rods`);
    expect(l.category).toBe('welded-internal');
    expect(l.source).toBe('elements');
    expect(l.sourceId).toBe(EQ);
    expect(l.label).toBe('Tie rods × 6 + spacers');
  });

  it('rods: 6 × tube(12, 6) × 5000 = 8.478π kg in the baffles plate material', () => {
    const p = prim(r, `${l.id}:rods`)!;
    close(p.finishedKg, 8.478 * PI);
    expect(p.material?.form).toBe('plate');
    expect(p.material?.specId).toBe('sa-516-70');
  });

  it('spacers: 6 × tube(19.05, 2.11) × (5000 − 9 × 6) = 8.32666092π kg in the tube material', () => {
    const p = prim(r, `${l.id}:spacers`)!;
    close(p.finishedKg, 8.32666092 * PI, 1e-8);
    expect(p.material?.form).toBe('tube');
    expect(p.material?.specId).toBe('sa-179');
  });

  it('line total = rods + spacers = 16.80466092π kg; basis names the baffle deduction', () => {
    close(l.finishedKg, 16.80466092 * PI, 1e-8);
    expect(l.basis).toContain('5000 − 9 × 6 = 4946');
  });

  it('baffle count not entered: spacers run the full rod length (5000) and the basis says so', () => {
    const r2 = run(
      body('AES', {
        tieRods: { count: 6, diameter: 12, length: 5000 },
        baffles: { type: 'single', cutPct: 0.25, spacing: 500, thickness: 6 },
      }),
    );
    // 6 × 0.28058569π × 5.0 = 8.41757070π kg
    close(prim(r2, `${bundleLineId(EQ, 'tieRods')}:spacers`)!.finishedKg, 8.4175707 * PI, 1e-8);
    expect(line(r2, 'tieRods')!.basis).toContain('baffle count not entered');
  });

  it('BWG tube wall comes from tube.tema with provenance: 3/4 in BWG 14 = 19.05 × 2.1082', () => {
    // (19.05 − 2.1082) × 2.1082 = 16.9418 × 2.1082 = 35.71670276;
    // kg/m = π × 7850 × 35.71670276 × 10⁻⁶ = 0.28037612π; × 4.946 m × 6 spacers = 8.32044...π kg.
    const r2 = run(
      body('AES', {
        tieRods: { count: 6, diameter: 12, length: 5000 },
        tubes: { ...body('AES').tubes, wall: 14, wallBasis: 'BWG' },
      }),
    );
    const kgPerM = (PI * 7850 * (19.05 - 2.1082) * 2.1082) / 1e6;
    close(prim(r2, `${bundleLineId(EQ, 'tieRods')}:spacers`)!.finishedKg, kgPerM * 4.946 * 6);
    close((19.05 - 2.1082) * 2.1082, 35.71670276, 1e-9);
    expect(line(r2, 'tieRods')!.provenance).toContainEqual(
      expect.objectContaining({ source: expect.stringContaining('tube.tema') }),
    );
  });

  it('a BWG with no tube.tema row: spacers left out with the resolver diagnostic, rods still weighed', () => {
    const r2 = run(
      body('AES', {
        tieRods: { count: 6, diameter: 12, length: 5000 },
        tubes: { ...body('AES').tubes, wall: 99, wallBasis: 'BWG' },
      }),
    );
    expect(prim(r2, `${bundleLineId(EQ, 'tieRods')}:spacers`)).toBeUndefined();
    close(line(r2, 'tieRods')!.finishedKg, 8.478 * PI);
    expect(diag(r2, 'dataset.row-missing')).toMatchObject({ sourceId: EQ, path: 'body.tubes.wall' });
  });

  it('a rod that does not fit inside the spacer tube bore warns (19.05 − 2 × 2.11 = 14.83 < 16)', () => {
    const r2 = run(body('AES', { tieRods: { count: 4, diameter: 16, length: 5000 } }));
    expect(diag(r2, 'exchanger.spacer-fit')).toMatchObject({
      severity: 'warning',
      path: 'body.tieRods.diameter',
    });
    expect(line(r2, 'tieRods')).toBeDefined();
  });

  it('baffles thicker than the rod length: spacers 0 and exchanger.spacer-length (error)', () => {
    const r2 = run(
      body('AES', {
        tieRods: { count: 4, diameter: 12, length: 50 },
        baffles: { type: 'single', count: 9, thickness: 6 },
      }),
    );
    expect(diag(r2, 'exchanger.spacer-length')).toMatchObject({
      severity: 'error',
      path: 'body.tieRods.length',
    });
    expect(prim(r2, `${bundleLineId(EQ, 'tieRods')}:spacers`)).toBeUndefined();
  });

  it('count 0 gives no line', () => {
    const r2 = run(body('AES', { tieRods: { count: 0, diameter: 12, length: 5000 } }));
    expect(line(r2, 'tieRods')).toBeUndefined();
  });

  it('baffle material spec applies to the rods', () => {
    const r2 = run(
      body('AES', {
        tieRods: { count: 6, diameter: 12, length: 5000 },
        baffles: { type: 'single', count: 9, thickness: 6, materialSpecId: 'sa-240-316l' },
      }),
    );
    // 8.478π × 8000 / 7850 = 8.64π kg
    close(prim(r2, `${bundleLineId(EQ, 'tieRods')}:rods`)!.finishedKg, 8.64 * PI);
  });
});

// ── Plates ───────────────────────────────────────────────────────────────────────────────────────────
// Pass partitions 2 × plate 500 long × 900 high × 10: 0.5 × 0.9 × 0.010 × 7850 = 35.325 kg each → 70.65 kg.
//   In a 316L channel (ρ 8000): 0.5 × 0.9 × 0.010 × 8000 × 2 = 72 kg.
// Impingement 300 × 300 × 10: 0.09 × 0.010 × 7850 = 7.065 kg.
// Longitudinal baffle 5000 × 980 × 8: 5.0 × 0.98 × 0.008 × 7850 = 307.72 kg.
describe('bundle hardware: partition plates, impingement plate, longitudinal baffle', () => {
  const plates = {
    partitionPlates: { count: 2, height: 900, length: 500, thickness: 10 },
    impingement: { width: 300, length: 300, thickness: 10 },
    longitudinalBaffle: { length: 5000, height: 980, thickness: 8 },
  };
  const r = run(body('AFU', { ...plates, tubes: { ...body('AFU').tubes, uTube: true } }));

  it('pass partition plates: 2 × 0.5 × 0.9 × 0.010 × 7850 = 70.65 kg, tube side', () => {
    const l = line(r, 'partitionPlates')!;
    expect(l.category).toBe('welded-internal');
    expect(l.label).toBe('Pass partition plates × 2');
    close(l.finishedKg, 70.65);
  });

  it('partition plates take the channel material (the spool before the first shell)', () => {
    const ss: Element = { ...channel, materialSpecId: 'sa-240-316l' };
    const r2 = run(
      body('AFU', { ...plates, elements: [ss, shell], tubes: { ...body('AFU').tubes, uTube: true } }),
    );
    close(line(r2, 'partitionPlates')!.finishedKg, 72);
  });

  it('impingement plate: 0.3 × 0.3 × 0.010 × 7850 = 7.065 kg', () => {
    const l = line(r, 'impingement')!;
    expect(l.label).toBe('Impingement plate');
    close(l.finishedKg, 7.065);
  });

  it('longitudinal baffle: 5.0 × 0.98 × 0.008 × 7850 = 307.72 kg, no TEMA warning on an F shell', () => {
    const l = line(r, 'longitudinalBaffle')!;
    expect(l.label).toBe('Longitudinal baffle');
    close(l.finishedKg, 307.72);
    expect(codes(r)).not.toContain('exchanger.longitudinal-baffle-unexpected');
    expect(codes(r)).not.toContain('exchanger.longitudinal-baffle-missing');
  });

  it('an F, G or H shell without a longitudinal baffle warns; an E shell with one warns', () => {
    for (const s of ['F', 'G', 'H']) {
      const r2 = run(body(`A${s}U`, { tubes: { ...body('AEU').tubes, uTube: true } }));
      expect(diag(r2, 'exchanger.longitudinal-baffle-missing')).toMatchObject({
        severity: 'warning',
        path: 'body.longitudinalBaffle',
      });
    }
    const r3 = run(body('AEU', { longitudinalBaffle: plates.longitudinalBaffle }));
    expect(diag(r3, 'exchanger.longitudinal-baffle-unexpected')).toMatchObject({ severity: 'warning' });
    close(line(r3, 'longitudinalBaffle')!.finishedKg, 307.72);
  });
});

// ── Built-in parts ───────────────────────────────────────────────────────────────────────────────────
// builtin.floating-head-cover at shell.ID 1000, defaults c 10, w_f 100, t_f 60, k_R 0.8, t_d 16:
//   flange annulus(od 1000 − 20 = 980, id 980 − 200 = 780, t 60) in forging (ρ 7850):
//     π/4 × (0.98² − 0.78²) × 0.060 × 7850 = π/4 × 0.352 × 471 = 41.448π kg = 130.214 kg;
//   dish sphere-zone(R = 0.8 × 1000 + 8 = 808, d_top 0, d_bot 780, t 16) in plate:
//     h = 808 − √(808² − 390²) = 808 − √500764 = 808 − 707.64680 = 100.35320 mm;
//     A = 2π × 0.808 × 0.1003532 m² → m = A × 0.016 × 7850 = 2π × 0.808 × 0.1003532 × 125.6 = 20.369π kg.
// builtin.backing-ring at shell.ID 1000: annulus(980, 780, 60) = 41.448π kg.
// builtin.expansion-joint at shell.OD 1020 (n 2, h 75, p 60, t 4): cylinder(d = 1020 + 75 − 4 = 1091 ID,
//   L = 2 × (150 + 30π) = 488.49556 mm, t 4): Dm = 1095; π × 1.095 × 0.48849556 × 0.004 × 7850 = π × 0.53490264 × 31.4 = 16.795943π kg.
describe('bundle hardware: floating head cover, backing ring, expansion joint', () => {
  const v = (id: string) => (id === BUNDLE_PARTS.expansionJoint ? undefined : '1.0.0');
  const seeded = temaDefaultBundleParts({ front: 'A', shell: 'E', rear: 'S' }, v);
  const r = run(body('AES', seeded));

  it('AES seeds the floating head cover and the split backing ring at qty 1', () => {
    expect(seeded).toEqual({
      floatingHead: { partId: 'builtin.floating-head-cover', partVersion: '1.0.0', qty: 1 },
      backingRing: { partId: 'builtin.backing-ring', partVersion: '1.0.0', qty: 1 },
    });
  });

  it('AET seeds only the cover; BEU and AEL seed nothing; a part with no loaded version is left out', () => {
    expect(temaDefaultBundleParts({ front: 'A', shell: 'E', rear: 'T' }, v)).toEqual({
      floatingHead: { partId: 'builtin.floating-head-cover', partVersion: '1.0.0', qty: 1 },
    });
    expect(temaDefaultBundleParts({ front: 'B', shell: 'E', rear: 'U' }, v)).toEqual({});
    expect(temaDefaultBundleParts({ front: 'A', shell: 'E', rear: 'L' }, v)).toEqual({});
    expect(temaDefaultBundleParts({ front: 'A', shell: 'E', rear: 'S' }, () => undefined)).toEqual({});
  });

  it('floating head cover bound to shell ID 1000: 41.448π + dish = 130.214 + 63.99 kg', () => {
    const l = line(r, 'floatingHead')!;
    expect(l.id).toBe(`${EQ}:floating-head-cover`);
    expect(l.category).toBe('pressure');
    const h = 808 - Math.sqrt(808 ** 2 - 390 ** 2);
    close(h, 100.3532, 1e-6);
    const dish = 2 * PI * 0.808 * (h / 1000) * 0.016 * 7850;
    close(dish, 20.369 * PI, 1e-4);
    close(l.finishedKg, 41.448 * PI + dish);
  });

  it('backing ring: annulus(980, 780, 60) = 41.448π kg', () => {
    close(line(r, 'backingRing')!.finishedKg, 41.448 * PI);
  });

  it('no TEMA part warnings on a fully seeded AES', () => {
    // Baffle notes (KERNEL §6.4: this fixture has no OTL preset, so baffles warn holes-missing) are not part checks.
    expect(codes(r).filter((c) => c.startsWith('exchanger.') && !c.startsWith('exchanger.baffle-'))).toEqual(
      [],
    );
  });

  it('S without the cover or the ring warns; T with a backing ring warns', () => {
    const bare = run(body('AES'));
    expect(diag(bare, 'exchanger.floating-head-missing')).toMatchObject({
      severity: 'warning',
      path: 'body.floatingHead',
    });
    expect(diag(bare, 'exchanger.backing-ring-missing')).toMatchObject({ path: 'body.backingRing' });
    const t = run(body('AET', seeded));
    expect(diag(t, 'exchanger.backing-ring-unexpected')).toMatchObject({ path: 'body.backingRing' });
    expect(codes(t)).not.toContain('exchanger.floating-head-missing');
  });

  it('expansion joint on a fixed-tubesheet shell, bound to shell OD 1020: 16.795943π kg', () => {
    const ej = { expansionJoint: { partId: BUNDLE_PARTS.expansionJoint, partVersion: '1.0.0', qty: 1 } };
    const fixed = run(body('AEL', ej));
    const l = line(fixed, 'expansionJoint')!;
    expect(l.category).toBe('pressure');
    close(l.finishedKg, ((PI * 1.095 * (2 * (150 + 30 * PI))) / 1000) * 0.004 * 7850);
    close(l.finishedKg, 16.795943 * PI, 1e-7);
    expect(codes(fixed)).not.toContain('exchanger.expansion-joint-unexpected');
    // On a U-tube bundle it is still weighed but warned.
    const u = run(body('BEU', ej));
    expect(diag(u, 'exchanger.expansion-joint-unexpected')).toMatchObject({ path: 'body.expansionJoint' });
    expect(line(u, 'expansionJoint')).toBeDefined();
  });

  it('a floating head on a U-tube bundle warns', () => {
    const u = run(body('BEU', { floatingHead: seeded.floatingHead! }));
    expect(diag(u, 'exchanger.floating-head-unexpected')).toBeDefined();
  });
});

describe('bundle hardware: plumbing', () => {
  it('exchangerTubeDims: mm basis as entered; BWG from tube.tema with provenance', () => {
    const ds = createDatasetResolver(buildDatasetIndex([TUBE_TEMA]).index);
    const mm = exchangerTubeDims(ds, body('AES').tubes);
    expect(mm).toEqual({ ok: true, value: { odMm: 19.05, wallMm: 2.11 } });
    const bwg = exchangerTubeDims(ds, { ...body('AES').tubes, wall: 16, wallBasis: 'BWG' });
    expect(bwg.ok && bwg.value.wallMm).toBe(1.651);
    expect(bwg.ok && bwg.value.provenance?.rowId).toBeDefined();
  });

  it('no hardware entered: no bundle lines; nothing is reported not evaluated', () => {
    const r = run(body('BEU'));
    // The fixture's 9 baffles give the baffle line (KERNEL §6.4), which is not bundle hardware. Test water
    // (KERNEL §6.6) follows the item lines.
    const items = r.lines.filter((l) => l.category !== 'test-water');
    expect(items.map((l) => l.id)).toEqual([`${CHANNEL}:element`, `${SHELL}:element`, `${EQ}:baffles`]);
    expect(diag(r, 'evaluate.builder-missing')).toBeUndefined();
  });

  it('is deterministic', () => {
    const b = body('AES', {
      tieRods: { count: 6, diameter: 12, length: 5000 },
      impingement: { width: 300, length: 300, thickness: 10 },
    });
    expect(run(b)).toEqual(run(b));
  });
});
