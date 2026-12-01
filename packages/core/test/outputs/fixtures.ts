// Synthetic evaluated lines and primitives for outputs/ tests (KERNEL §19). TEST INPUTS only: masses are round
// numbers chosen so every expected sum can be checked by hand in the test that uses them.
import type { BucketFlags, Category, EvaluatedLine, PrimitiveResult } from '../../src/index';

export const ALL: BucketFlags = {
  fabrication: true,
  empty: true,
  operating: true,
  shopHydro: true,
  siteHydro: true,
};
export const NONE: BucketFlags = {
  fabrication: false,
  empty: false,
  operating: false,
  shopHydro: false,
  siteHydro: false,
};

export function line(
  id: string,
  category: Category,
  finishedKg: number,
  patch: Partial<EvaluatedLine> = {},
): EvaluatedLine {
  return {
    id,
    source: 'custom',
    sourceId: id,
    label: id,
    category,
    primitives: [],
    flags: {},
    finishedKg,
    basis: `${id} → ${finishedKg} kg`,
    provenance: [],
    buckets: ALL,
    allowancePct: 0,
    ...patch,
  };
}

const CS_PLATE = { specId: 'sa-516-70', specName: 'SA-516-70', familyId: 'cs', form: 'plate' } as const;
const CS_FORGING = { specId: 'sa-105', specName: 'SA-105', familyId: 'cs', form: 'forging' } as const;
const CS_PIPE = { specId: 'sa-106-b', specName: 'SA-106 Gr.B', familyId: 'cs', form: 'pipe' } as const;

/**
 * A small equipment result:
 * - L1 pressure: shell cylinder t 12, SA-516-70 plate, 3600 kg (no ordered mass)
 * - L2 pressure: dished head (solid volume) of element E2 (t 14), SA-516-70 plate, 800 kg, ordered 1000 kg
 * - N1 nozzle: neck pipe NPS 6 SCH 40 SA-106 Gr.B 20 kg (0.7 m); flange SA-105 11.8 kg; pad annulus t 12
 *   SA-516-70 15 kg; cut-out plate-circle t 12 SA-516-70 −4 kg  → line 42.8 kg
 * - X insulation: area primitive, no material, 300 kg
 * - W test-water: volume primitive, no material, 30000 kg
 */
export function smallResult(): { lines: EvaluatedLine[]; primitives: PrimitiveResult[] } {
  const lines: EvaluatedLine[] = [
    line('L1', 'pressure', 3600, {
      source: 'elements',
      sourceId: 'E1',
      primitives: [{ id: 'L1:shell', kind: 'cylinder', params: { d: 2000, t: 12, L: 6000 }, qty: 1 }],
    }),
    line('L2', 'pressure', 800, {
      source: 'elements',
      sourceId: 'E2',
      orderedKg: 1000,
      primitives: [
        { id: 'L2:head', kind: 'volume', params: { volumeM3: 0.1, orderedVolumeM3: 0.127 }, qty: 1 },
      ],
    }),
    line('N1', 'nozzle', 42.8, {
      source: 'nozzles',
      primitives: [
        { id: 'N1:neck', kind: 'pipe', params: { nps: 6, schedule: '40', L: 700 }, qty: 1 },
        { id: 'N1:flange', kind: 'fixed', params: { kg: 11.8 }, qty: 1 },
        { id: 'N1:pad', kind: 'annulus', params: { od: 200, id: 100, t: 12 }, qty: 1 },
        { id: 'N1:cutout', kind: 'plate-circle', params: { d: 100, t: 12 }, qty: -1 },
      ],
    }),
    line('X', 'insulation', 300, {
      primitives: [{ id: 'X:insulation', kind: 'area', params: { areaM2: 60, kgPerM2: 5 }, qty: 1 }],
    }),
    line('W', 'test-water', 30000, {
      primitives: [{ id: 'W:volume', kind: 'volume', params: { volumeM3: 30, kgPerM3: 1000 }, qty: 1 }],
    }),
  ];
  const pr = (p: Omit<PrimitiveResult, 'basis'>): PrimitiveResult => ({ ...p, basis: p.id });
  const primitives: PrimitiveResult[] = [
    pr({ lineId: 'L1', id: 'L1:shell', kind: 'cylinder', qty: 1, finishedKg: 3600, material: CS_PLATE }),
    pr({
      lineId: 'L2',
      id: 'L2:head',
      kind: 'volume',
      qty: 1,
      finishedKg: 800,
      orderedKg: 1000,
      material: CS_PLATE,
    }),
    pr({
      lineId: 'N1',
      id: 'N1:neck',
      kind: 'pipe',
      qty: 1,
      finishedKg: 20,
      lengthM: 0.7,
      material: CS_PIPE,
    }),
    pr({ lineId: 'N1', id: 'N1:flange', kind: 'fixed', qty: 1, finishedKg: 11.8, material: CS_FORGING }),
    pr({ lineId: 'N1', id: 'N1:pad', kind: 'annulus', qty: 1, finishedKg: 15, material: CS_PLATE }),
    pr({ lineId: 'N1', id: 'N1:cutout', kind: 'plate-circle', qty: -1, finishedKg: -4, material: CS_PLATE }),
    pr({ lineId: 'X', id: 'X:insulation', kind: 'area', qty: 1, finishedKg: 300 }),
    pr({ lineId: 'W', id: 'W:volume', kind: 'volume', qty: 1, finishedKg: 30000 }),
  ];
  return { lines, primitives };
}

/** A vessel body whose element E2 is 14 mm thick (the head thickness for the plate list). */
export const SMALL_BODY = {
  kind: 'vessel',
  orientation: 'horizontal',
  elements: [
    { id: 'E1', type: 'shell', diameterBasis: 'ID', diameter: 2000, thickness: 12, length: 6000 },
    { id: 'E2', type: 'head-ellip', diameterBasis: 'ID', diameter: 2000, thickness: 14, straightFlange: 50 },
  ],
} as const;
