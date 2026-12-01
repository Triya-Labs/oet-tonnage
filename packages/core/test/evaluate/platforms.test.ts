// Platforms builder (docs/KERNEL.md §5, §16.7, ADR-0027): ring-sector grating, handrail on the outer arc, ladder
// and cage, platform clips as a part. Preset rows are synthetic round values (not catalogue data). Shell 1000 ID
// × 10 → OD 1020. Expected values are derived by hand in the comments.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HANDRAIL_PRESET,
  DEFAULT_PLATFORM_CLEARANCE_MM,
  buildDatasetIndex,
  createEvaluationContext,
  evaluateEquipment,
  type Element,
  type Equipment,
  type EvaluationEnvironment,
  type PlatformItem,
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

const PLATFORM = preset('platform', ['key', 'kgPerM2'], [['GRATING A', 40]]);
const HANDRAIL = preset('handrail', ['key', 'kgPerM'], [[DEFAULT_HANDRAIL_PRESET, 10]]);

const ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  datasets: buildDatasetIndex([PLATFORM, HANDRAIL]).index,
  parts: { builtin: [LUG] },
};

const EQ = uid('e0');
const SHELL = uid('e2');
const SKIRT = uid('e4');
const P1 = uid('f1');

const shell: Element = {
  id: SHELL,
  type: 'shell',
  diameterBasis: 'ID',
  diameter: 1000,
  thickness: 10,
  length: 10000,
};

function run(platforms: PlatformItem[], patch: Partial<Equipment> = {}, env = ENV) {
  const eq = equipment({
    id: EQ,
    type: 'vessel-vertical',
    body: { kind: 'vessel', orientation: 'vertical', elements: [shell] },
    platforms,
    ...patch,
  });
  return evaluateEquipment(createEvaluationContext(project([eq]), env), eq);
}

const platform = (patch: Partial<PlatformItem> = {}): PlatformItem => ({
  id: P1,
  elevation: 8000,
  spanDeg: 180,
  width: 1000,
  presetId: 'GRATING A',
  clearance: 100,
  ...patch,
});

const line = (r: ReturnType<typeof run>, id: string) => r.result.lines.find((l) => l.id === id);

// D_in = 1020 + 2 × 100 = 1220; D_out = 1220 + 2 × 1000 = 3220.
// grating A = 180/360 × π/4 × (3.22² − 1.22²) = 0.125π × (10.3684 − 1.4884) = 0.125π × 8.88 = 1.11π m²
//   × 40 kg/m² = 44.4π kg
// handrail = 180/360 × π × 3.22 = 1.61π m × 10 kg/m = 16.1π kg
// line 60.5π kg = 190.066 kg
describe('platforms builder', () => {
  const r = run([platform()]);

  it('grating 1.11π m² × 40 + handrail 1.61π m × 10 = 60.5π kg, category platform', () => {
    const l = line(r, `${P1}:platform`)!;
    expect(l.category).toBe('platform');
    expect(l.source).toBe('platforms');
    expect(l.label).toBe('Platform EL 8000, 180° × 1000 mm');
    close(l.finishedKg, 60.5 * PI);
    const prims = r.result.primitives!.filter((p) => p.lineId === l.id);
    expect(prims.map((p) => p.id)).toEqual([`${P1}:platform:grating`, `${P1}:platform:handrail`]);
    close(prims[0]!.finishedKg, 44.4 * PI);
    close(prims[0]!.areaM2, 1.11 * PI);
    close(prims[1]!.finishedKg, 16.1 * PI);
    expect(l.basis).toContain('(3220² − 1220²)');
    expect(l.provenance).toContainEqual(
      expect.objectContaining({ source: 'preset.platform', rowId: 'GRATING A' }),
    );
    expect(l.provenance).toContainEqual(expect.objectContaining({ source: 'preset.handrail' }));
  });

  it('platforms are operating and site-hydro only (PRD §6 rule matrix)', () => {
    const b = line(r, `${P1}:platform`)!.buckets;
    expect([b.fabrication, b.empty, b.operating, b.shopHydro, b.siteHydro]).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  it('default clearance 50 mm: D_in 1120, D_out 3120', () => {
    // grating 0.5 × π/4 × (3.12² − 1.12²) = 0.125π × (9.7344 − 1.2544) = 1.06π m² × 40 = 42.4π
    // handrail 0.5 × π × 3.12 = 1.56π m × 10 = 15.6π; Σ 58π
    expect(DEFAULT_PLATFORM_CLEARANCE_MM).toBe(50);
    close(line(run([platform({ clearance: undefined })]), `${P1}:platform`)!.finishedKg, 58 * PI);
  });

  it('clears the insulation on the shell: 50 mm layer → D_in 1320, D_out 3320', () => {
    // grating 0.125π × (3.32² − 1.32²) = 0.125π × (11.0224 − 1.7424) = 1.16π m² × 40 = 46.4π
    // handrail 0.5π × 3.32 = 1.66π m × 10 = 16.6π; Σ 63π
    const a = run([platform()], {
      insulation: [
        {
          id: uid('b1'),
          elementIds: [],
          kind: 'hot',
          thickness: 50,
          density: 100,
          claddingKgPerM2: 0,
          extraPct: 0,
        },
      ],
    });
    close(line(a, `${P1}:platform`)!.finishedKg, 63 * PI);
  });

  it('full circle with a typed handrail rate, ladder and cage', () => {
    // 360°: grating 0.25π × 8.88 = 2.22π m² × 40 = 88.8π; handrail π × 3.22 = 3.22π m × 12 = 38.64π
    // ladder 6 m × 15 = 90 kg; cage 6 m × 8 = 48 kg; Σ 127.44π + 138
    const a = run([
      platform({ spanDeg: 360, handrailKgPerM: 12, ladder: { height: 6000, kgPerM: 15, cageKgPerM: 8 } }),
    ]);
    close(line(a, `${P1}:platform`)!.finishedKg, 127.44 * PI + 138);
    expect(line(a, `${P1}:platform`)!.basis).toContain('ladder 6 m × 15 kg/m');
  });

  it('handrailKgPerM 0 → no handrail primitive', () => {
    const a = run([platform({ handrailKgPerM: 0 })]);
    close(line(a, `${P1}:platform`)!.finishedKg, 44.4 * PI);
  });

  it('clips: a part instance, line <id>:clips with the part category (welded-external)', () => {
    // LUG: 100 × 200 × 10 plate = 1.57 kg × qty 6 = 9.42 kg
    const a = run([platform({ clips: { partId: 'test-lug', partVersion: '1.0.0', qty: 6 } })]);
    const c = line(a, `${P1}:clips`)!;
    expect(c.category).toBe('welded-external');
    expect(c.source).toBe('platforms');
    close(c.finishedKg, 9.42);
    expect(c.buckets.fabrication).toBe(true);
  });

  it('sizes on the first shell, not a skirt listed before it', () => {
    const skirt: Element = { ...shell, id: SKIRT, type: 'skirt', diameter: 1500, length: 2000 };
    const a = run([platform()], {
      body: { kind: 'vessel', orientation: 'vertical', elements: [skirt, shell] },
    });
    close(line(a, `${P1}:platform`)!.finishedKg, 60.5 * PI);
  });

  it('no shell → platform.shell-missing warning, no platform line; clips still expand', () => {
    const a = run([platform({ clips: { partId: 'test-lug', partVersion: '1.0.0', qty: 1 } })], {
      body: { kind: 'vessel', orientation: 'vertical', elements: [] },
    });
    expect(a.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'platform.shell-missing', severity: 'warning', path: 'platforms.0' }),
    );
    expect(line(a, `${P1}:platform`)).toBeUndefined();
    close(line(a, `${P1}:clips`)!.finishedKg, 1.57);
  });

  it('unknown grating preset → diagnostic on presetId; the handrail still counts', () => {
    const a = run([platform({ presetId: 'NOPE' })]);
    expect(a.result.diagnostics).toContainEqual(expect.objectContaining({ path: 'platforms.0.presetId' }));
    close(line(a, `${P1}:platform`)!.finishedKg, 16.1 * PI);
  });

  it('no evaluate.builder-missing for platforms', () => {
    expect(r.result.diagnostics.map((d) => d.code)).not.toContain('evaluate.builder-missing');
  });
});
