// Shape of the per-kind primitive fixtures (docs/TESTING.md §3). Every expected value is derived by
// hand in a comment next to it, with the arithmetic shown, before the implementation existed.
import type { PrimitiveKind, ParamValue } from '../../../src/index';

export interface PrimitiveFixture {
  /** What the case shows. */
  name: string;
  kind: PrimitiveKind;
  params: Record<string, ParamValue>;
  /** Defaults to 1. */
  qty?: number;
  /** Density of the resolved material, kg/m³. Omitted for rate kinds (a solid `volume` needs it). */
  density?: number;
  /** Stub dataset rows the evaluator would get from `datasets/` (synthetic values, not shipped data). */
  pipeRow?: { od: number; wall: number };
  sectionRow?: { kgPerM: number };
  expected: {
    /** Unit mass × qty, kg (signed). */
    finishedKg: number;
    /** Area the mass is computed from, m², × qty. */
    areaM2?: number;
    /** Solid (material) volume, m³, × qty. */
    solidVolumeM3?: number;
    /** Developed length, m, × qty. */
    lengthM?: number;
    /** Mass per metre used, kg/m. */
    kgPerM?: number;
    /** Ordered mass, kg, × qty (solid `volume` with `orderedVolumeM3`). */
    orderedKg?: number;
    /** Exact basis string, when the case pins it. */
    basis?: string;
  };
}
