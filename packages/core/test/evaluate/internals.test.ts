// Internals builder (docs/KERNEL.md §5, §16.7, ADR-0027): trays (deck + support ring), packing (bed, support
// grid, hold-down, distributors), demisters, and part internals. Preset rows are synthetic round values (not
// catalogue data). Shell 1000 ID × 10 × 10 000, ρ 7850 kg/m³. Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEMISTER_PAD_MM,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type InternalItem,
} from '../../src/index';
import { equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';
import { LUG } from '../fixtures/parts';

const PI = Math.PI;

function close(actual: number | undefined, expected: number, rel = 1e-9): void {
  expect(actual).toBeDefined();
  expect(Math.abs(actual! - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

const preset = (name: string, columns: string[], rows: unknown[][]) => ({
  name: `preset.${name}`,
  version: '0.1.0',
  kind: 'preset',
  source: 'synthetic test fixture',
  units: { mass: 'kg', length: 'mm' },
  columns,
  rows,
});

const TRAYS = preset(
  'trays',
  ['key', 'kgPerM2'],
  [
    ['GENERIC', 100],
    ['VALVE SS', 40],
  ],
);
const PACKING = preset('packing', ['key', 'kgPerM3'], [['RING 25', 400]]);
const SUPPORT = preset('packing-support', ['key', 'kgPerM2'], [['GRID A', 50]]);
const HOLDDOWN = preset('packing-holddown', ['key', 'kgPerM2'], [['HD A', 20]]);
const DEMISTER = preset(
  'demister',
  ['key', 'kgPerM3'],
  [
    ['MESH 144', 144],
    ['BAD', 'n/a'],
  ],
);

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([TRAYS, PACKING, SUPPORT, HOLDDOWN, DEMISTER]).index,
  parts: { builtin: [LUG] },
};

const EQ = uid('e0');
const SHELL = uid('e2');
const SHELL2 = uid('e5');
const I1 = uid('d1');

const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 10000,
};

function run(internals: InternalItem[], elements: Element[] = [shell], patch: Partial<Equipment> = {}) {
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: { kind: 'vessel', orientation: 'vertical', elements },
    internals,
    ...patch,
  });
  return evaluateEquipment(createEvaluationContext(project([eq]), ENV), eq);
}

const trays = (patch: Partial<Extract<InternalItem, { kind: 'trays' }>> = {}): InternalItem => ({
  id: I1,
  kind: 'trays',
  trayType: 'valve',
  bottomElevation: 1000,
  topElevation: 5000,
  spacing: 600,
  ...patch,
});

const line = (r: ReturnType<typeof run>, id: string) => r.result.lines.find((l) => l.id === id);
const codes = (r: ReturnType<typeof run>) => r.result.diagnostics.map((d) => d.code);

// Count = floor((5000 − 1000) / 600) + 1 = floor(6.667) + 1 = 7.
// Deck: π/4 × 1.0² = 0.25π m² × 100 kg/m² (GENERIC) = 25π kg per tray; × 7 = 175π kg = 549.779 kg.
// Ring: annulus(od 1000, id 1000 − 2 × 60 = 880, t 10): π/4 × (1.0² − 0.88²) = π/4 × 0.2256 = 0.0564π m²
//   × 0.010 m × 7850 = 4.4274π kg per ring; × 7 = 30.9918π kg = 97.364 kg.
describe('internals builder: trays', () => {
  const r = run([trays()]);

  it('deck line: 7 trays × π/4 × 1.0² × 100 kg/m² = 175π kg, category tray, preset provenance', () => {
    const deck = line(r, `${I1}:trays`)!;
    expect(deck.category).toBe('tray');
    expect(deck.source).toBe('internals');
    expect(deck.label).toBe('Trays (valve) × 7');
    close(deck.finishedKg, 175 * PI);
    expect(deck.basis).toContain('7 trays = floor(4000 / 600) + 1');
    expect(deck.basis).toContain('preset.trays');
    expect(deck.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.trays', rowId: 'GENERIC' }),
    );
  });

  it('support rings: 7 × annulus(1000, 880, 10) = 30.9918π kg, category welded-internal, shell material', () => {
    const ring = line(r, `${I1}:rings`)!;
    expect(ring.category).toBe('welded-internal');
    close(ring.finishedKg, 30.9918 * PI);
    const p = r.result.primitives!.find((x) => x.id === `${I1}:rings:ring`)!;
    expect(p.material?.form).toBe('plate');
  });

  it('no builder-missing and no errors', () => {
    expect(codes(r)).not.toContain('evaluate.builder-missing');
    expect(r.result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('trays land in every bucket (shop-fitted by default); site-fitted trays read the tray-site row', () => {
    expect(line(r, `${I1}:trays`)!.buckets).toEqual({
      fabrication: true,
      empty: true,
      operating: true,
      shopHydro: true,
      siteHydro: true,
    });
    const site = run([trays({ shopFitted: false })]);
    expect(line(site, `${I1}:trays`)!.buckets.fabrication).toBe(false);
    expect(line(site, `${I1}:trays`)!.buckets.empty).toBe(true);
    // The welded ring stays shop-fabricated.
    expect(line(site, `${I1}:rings`)!.buckets.fabrication).toBe(true);
  });

  it('an entered count wins; preset and ring size from the item; no ring with supportRing false', () => {
    // 40 × 0.25π × 40 kg/m² = 400π kg; ring annulus(1000, 1000 − 2 × 50 = 900, 8):
    // π/4 × (1 − 0.81) = 0.0475π m² × 0.008 × 7850 = 2.983π kg × 40 = 119.32π kg
    const a = run([trays({ count: 40, presetId: 'VALVE SS', supportRing: { width: 50, thickness: 8 } })]);
    close(line(a, `${I1}:trays`)!.finishedKg, 400 * PI);
    close(line(a, `${I1}:rings`)!.finishedKg, 119.32 * PI);
    const b = run([trays({ supportRing: false })]);
    expect(line(b, `${I1}:rings`)).toBeUndefined();
  });

  it('sized on the named element: ID 1200 → deck 7 × π/4 × 1.44 × 100 = 252π kg', () => {
    const e2: Element = { ...shell, id: SHELL2, diameter: 1200 };
    const a = run([trays({ elementId: SHELL2 })], [shell, e2]);
    close(line(a, `${I1}:trays`)!.finishedKg, 252 * PI);
  });

  it('OD basis: OD 1020, t 10 → ID 1000, same deck', () => {
    const a = run([trays()], [{ ...shell, diameterBasis: 'OD', diameter: 1020 }]);
    close(line(a, `${I1}:trays`)!.finishedKg, 175 * PI);
  });

  it('top below bottom without a count → internals.range-invalid error, no lines', () => {
    const a = run([trays({ topElevation: 500 })]);
    expect(a.result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'internals.range-invalid',
        severity: 'error',
        path: 'internals.0.topElevation',
      }),
    );
    expect(line(a, `${I1}:trays`)).toBeUndefined();
  });

  it('unknown element → evaluate.element-unknown, sized on the first shell', () => {
    const a = run([trays({ elementId: uid('ff') })]);
    expect(a.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'evaluate.element-unknown', path: 'internals.0.elementId' }),
    );
    close(line(a, `${I1}:trays`)!.finishedKg, 175 * PI);
  });

  it('no shell → internals.shell-missing warning, no lines', () => {
    const a = run([trays()], []);
    expect(a.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'internals.shell-missing', severity: 'warning', path: 'internals.0' }),
    );
    expect(a.result.lines).toEqual([]);
  });

  it('unknown preset → the resolver diagnostic on presetId; the ring still counts', () => {
    const a = run([trays({ presetId: 'NOPE' })]);
    expect(a.result.diagnostics).toContainEqual(expect.objectContaining({ path: 'internals.0.presetId' }));
    expect(line(a, `${I1}:trays`)).toBeUndefined();
    close(line(a, `${I1}:rings`)!.finishedKg, 30.9918 * PI);
  });
});

// Packing, ID 1000 → A = 0.25π m²; bed 2000 mm → V = 0.5π m³.
// bed 0.5π × 400 kg/m³ = 200π; hold-down 0.25π × 20 = 5π; distributor 150 kg → packing line 205π + 150 kg.
// support grid 0.25π × 50 = 12.5π kg, category welded-internal.
describe('internals builder: packing', () => {
  const item: InternalItem = {
    id: I1,
    kind: 'packing',
    presetId: 'RING 25',
    bedHeight: 2000,
    supportGrid: { presetId: 'GRID A' },
    holdDown: { presetId: 'HD A' },
    distributors: [{ label: 'liquid distributor', kg: 150 }],
  };
  const r = run([item]);

  it('packing line: bed 200π + hold-down 5π + distributor 150 kg, category packing', () => {
    const l = line(r, `${I1}:packing`)!;
    expect(l.category).toBe('packing');
    close(l.finishedKg, 205 * PI + 150);
    close(l.volumeM3, 0.5 * PI); // bed volume reported
    expect(r.result.primitives!.filter((p) => p.lineId === l.id).map((p) => p.id)).toEqual([
      `${I1}:packing:bed`,
      `${I1}:packing:hold-down`,
      `${I1}:packing:distributor-1`,
    ]);
    expect(l.basis).toContain('liquid distributor');
  });

  it('support grid: 0.25π × 50 = 12.5π kg, category welded-internal', () => {
    const l = line(r, `${I1}:support-grid`)!;
    expect(l.category).toBe('welded-internal');
    close(l.finishedKg, 12.5 * PI);
  });

  it('packing is operating-only under the default rule matrix', () => {
    const b = line(r, `${I1}:packing`)!.buckets;
    expect([b.fabrication, b.empty, b.operating, b.shopHydro, b.siteHydro]).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('rates typed on the item win over presets: 300 kg/m³, grid 40, hold-down 10', () => {
    // bed 0.5π × 300 = 150π; hold-down 0.25π × 10 = 2.5π; grid 0.25π × 40 = 10π
    const a = run([
      { ...item, kgPerM3: 300, supportGrid: { kgPerM2: 40 }, holdDown: { kgPerM2: 10 }, distributors: [] },
    ]);
    close(line(a, `${I1}:packing`)!.finishedKg, 152.5 * PI);
    close(line(a, `${I1}:support-grid`)!.finishedKg, 10 * PI);
  });

  it('a grid with neither rate nor preset → internals.rate-missing; the bed still counts', () => {
    const a = run([{ ...item, holdDown: {}, distributors: [] }]);
    expect(a.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'internals.rate-missing', path: 'internals.0.holdDown' }),
    );
    close(line(a, `${I1}:packing`)!.finishedKg, 200 * PI);
  });

  it('unknown packing preset → diagnostic on presetId, no bed', () => {
    const a = run([{ ...item, presetId: 'NOPE', holdDown: undefined, distributors: [] }]);
    expect(a.result.diagnostics).toContainEqual(expect.objectContaining({ path: 'internals.0.presetId' }));
    expect(line(a, `${I1}:packing`)).toBeUndefined();
    close(line(a, `${I1}:support-grid`)!.finishedKg, 12.5 * PI);
  });
});

// Demister: default pad thickness 150 mm; 144 kg/m³ × 0.150 m = 21.6 kg/m²; area π/4 × 1.0² = 0.25π m² → 5.4π kg.
describe('internals builder: demister', () => {
  it('default pad: area of the shell cross-section × 144 kg/m³ × 0.150 m = 5.4π kg, category packing', () => {
    expect(DEFAULT_DEMISTER_PAD_MM).toBe(150);
    const r = run([{ id: I1, kind: 'demister', presetId: 'MESH 144' }]);
    const l = line(r, `${I1}:demister`)!;
    expect(l.category).toBe('packing');
    close(l.finishedKg, 5.4 * PI);
    expect(l.basis).toContain('150 mm × 144 kg/m³');
  });

  it('area and kg/m² from the item: 2 m² × 30 = 60 kg; welded → welded-internal', () => {
    const r = run([{ id: I1, kind: 'demister', presetId: 'MESH 144', area: 2, kgPerM2: 30, welded: true }]);
    const l = line(r, `${I1}:demister`)!;
    expect(l.category).toBe('welded-internal');
    close(l.finishedKg, 60);
  });

  it('a preset row without kgPerM3 → dataset.value-missing error', () => {
    const r = run([{ id: I1, kind: 'demister', presetId: 'BAD' }]);
    expect(r.result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'dataset.value-missing',
        severity: 'error',
        path: 'internals.0.presetId',
      }),
    );
    expect(line(r, `${I1}:demister`)).toBeUndefined();
  });
});

describe('internals builder: part items and order', () => {
  it('part internals keep their flags; items keep their order', () => {
    // LUG part: plate 100 × 200 × 10 (cls 150 → t 10) = 0.0002 m³ × 7850 = 1.57 kg
    const P = uid('d2');
    const r = run([
      { id: P, kind: 'part', shopFitted: false, part: { partId: 'test-lug', partVersion: '1.0.0', qty: 1 } },
      trays(),
    ]);
    expect(r.result.lines.map((l) => l.id).slice(0, 4)).toEqual([
      `${SHELL}:element`,
      `${P}:part`,
      `${I1}:trays`,
      `${I1}:rings`,
    ]);
    const p = line(r, `${P}:part`)!;
    expect(p.flags.shopFitted).toBe(false);
    close(p.finishedKg, 1.57);
  });
});
