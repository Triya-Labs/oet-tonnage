// Built-in parametric parts (ROADMAP M2 item 7, PRD §12.4/§12.6, KERNEL §4–§6), vendored from oet-datasets
// `parts/` into datasets/parts/ by `pnpm sync:datasets`. Each part is expanded at one shell and weighed by
// geometry/ against a hand calculation (KERNEL §1 formulas, ρ = 7850 kg/m³). Pipe rows come from the vendored
// pipe.b36: NPS 6 Sch 40 OD 168.275 wall 7.112; NPS 2 XS 60.325 / 5.5372; NPS 12 XS 323.85 / 12.7.
//
// Common bindings: shell.OD 3000, shell.ID 2976, shell.t 12, nozzle.NPS 4.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  createDatasetResolver,
  createEvaluationContext,
  createPartLibrary,
  evaluateEquipment,
  expandPart,
  findPart,
  parsePart,
  primitiveGeometry,
  sumLineMass,
  type BindingValues,
  type Part,
} from '../../src/index';
import { drumBody, equipment, project, uid } from '../fixtures/evaluate';
import { BUILTIN_SPECS, FAMILIES } from '../fixtures/materials';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const PARTS_DIR = join(ROOT, 'parts');
const FILES = readdirSync(PARTS_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();
const RAW = new Map(FILES.map((f) => [f, JSON.parse(readFileSync(join(PARTS_DIR, f), 'utf8')) as unknown]));
const PARTS = new Map<string, Part>();
for (const raw of RAW.values()) {
  const r = parsePart(raw);
  if (r.ok) PARTS.set(r.part.id, r.part);
}
const PIPE_B36 = JSON.parse(readFileSync(join(ROOT, 'pipe.b36.json'), 'utf8')) as unknown;
const GEO = createDatasetResolver(buildDatasetIndex([PIPE_B36]).index).geometryResolvers();

const SHELL: BindingValues = { 'shell.OD': 3000, 'shell.ID': 2976, 'shell.t': 12, 'nozzle.NPS': 4 };
const PI = Math.PI;

function close(actual: number, expected: number, rel = 1e-9): void {
  expect(Math.abs(actual - expected) / Math.max(1, Math.abs(expected))).toBeLessThan(rel);
}

/** Expand a built-in part and weigh it: Σ primitive kg (KERNEL §1.1), qty per primitive, all diagnostics. */
function weigh(id: string, inputValues: Record<string, number> = {}, bindings: BindingValues = SHELL) {
  const part = PARTS.get(id);
  if (!part) throw new Error(`no built-in part ${id}`);
  const x = expandPart(part, { qty: 1, inputValues }, { idPrefix: 'p', bindings });
  const geo = x.primitives.map((p) => primitiveGeometry(p, { densityKgM3: 7850, ...GEO }));
  return {
    kg: sumLineMass(
      'p',
      geo.map((g) => g.finishedKg),
    ).finishedKg,
    qty: Object.fromEntries(x.primitives.map((p) => [p.id.slice(2), p.qty])),
    diagnostics: [...x.diagnostics, ...geo.flatMap((g) => g.diagnostics)],
    expansion: x,
  };
}

describe('vendored built-in parts', () => {
  it('ships the 18 parts of PRD §12.6 (+ KERNEL §4 lugs) and the ring girder (ADR-0106), ids builtin.<file>, scope builtin', () => {
    expect(FILES.map((f) => f.replace(/\.json$/, ''))).toEqual([
      'anchor-chairs',
      'backing-ring',
      'base-ring',
      'clip',
      'davit',
      'expansion-joint',
      'floating-head-cover',
      'insulation-support-ring',
      'internal-dome',
      'leg-set',
      'lifting-lug',
      'packing-support-ring',
      'ring-girder',
      'saddle-set',
      'support-lugs',
      'tailing-lug',
      'tray-support-ring',
      'trunnion',
      'vortex-breaker',
    ]);
    for (const [f, raw] of RAW) {
      const r = parsePart(raw);
      expect(r.diagnostics, f).toEqual([]);
      expect(r.ok && [r.part.id, r.part.scope]).toEqual([`builtin.${f.replace(/\.json$/, '')}`, 'builtin']);
    }
  });

  it('every part expands and weighs with no diagnostics at the common shell, and loads as the builtin layer', () => {
    const lib = createPartLibrary({ builtin: [...PARTS.values()] });
    for (const id of PARTS.keys()) {
      const w = weigh(id);
      expect(w.diagnostics, id).toEqual([]);
      expect(w.kg, id).toBeGreaterThan(0);
      const found = findPart(lib, id, '1.0.0');
      expect(found.ok && [found.entry.layer, found.diagnostics], id).toEqual(['builtin', []]);
    }
  });
});

describe('supports (KERNEL §4)', () => {
  it('saddle set: rule defaults, two saddles, hand-derived 2319.294 kg at OD 3000, t 12', () => {
    // t = max(12, 8) = 12; arc 120° → table chord row 120 → k_chord = sin 60° = 0.866025; n_saddles 2.
    //   wear  w = π·(3000 + 12)·120/360 = 3154.159024 mm, h = 0.3·3000 = 900
    //         3.154159024 × 0.9 × 0.012 × 7850 = 267.409602 kg × 2                   = 534.819204
    //   web   w = 0.866025·3000 = 2598.075, h = 900: 2.598075 × 0.9 × 0.012 × 7850 = 220.264799 kg × 2 = 440.529597
    //   base  2598.075 × 900 × 12, same                                         220.264799 kg × 2 = 440.529597
    //   ribs  qty = 2·2·(floor(2598.075/500) + 1) = 4·6 = 24; w = (900 − 12)/2 = 444, h = 900
    //         0.444 × 0.9 × 0.012 × 7850 = 37.64232 kg × 24                               = 903.41568
    //   Σ = 534.819204 + 440.529597 + 440.529597 + 903.41568                         = 2319.294078 kg
    const w = weigh('builtin.saddle-set');
    expect(w.qty).toEqual({ wear: 2, web: 2, base: 2, rib: 24 });
    close(w.kg, 2319.294078144056);
    expect(w.expansion.basis).toContain('k_chord = 0.866025 (table chord, arc = 120 → row 120)');
    expect(w.expansion.basis).toContain(
      'rib.qty = 2*n_saddles*(floor(k_chord*D/s_rib) + 1) = 2*2*(floor(0.866025*3000/500) + 1) = 24',
    );
  });

  it('saddle set: a 150° arc takes sin 75° from the chord table', () => {
    // row 150 → k_chord = sin 75° = 0.965926 (6 decimals)
    const w = weigh('builtin.saddle-set', { arc: 150 });
    expect(w.expansion.inputs.find((i) => i.name === 'k_chord')!.value).toBe(0.965926);
  });

  it('base ring: width 0.08·OD centred on the skirt OD, 1.5 × skirt t', () => {
    // od = 3000 + 240 = 3240, id = 3000 − 240 = 2760, t = 1.5·12 = 18
    // π/4·(3240² − 2760²) = π/4·(10 497 600 − 7 617 600) = π/4·2 880 000 = 2 261 946.711 mm²
    // × 0.018 m × 1e-6 × 7850 = 319.613070 kg
    close(weigh('builtin.base-ring').kg, 319.6130702056112);
  });

  it('anchor chairs: 12 chairs at OD 3000 (OD class ≤ 3000), hand-derived 279.049 kg', () => {
    // gusset 0.15 × 0.3 × 0.02 × 7850 = 7.065 kg × 24 = 169.56
    // top    0.2 × 0.2 × 0.03 × 7850 = 9.42 kg × 12   = 113.04
    // hole   π/4·0.04² × 0.03 × 7850 = 0.295938 kg × −12 = −3.551256
    // Σ = 169.56 + 113.04 − 3.551256 = 279.048744 kg
    const w = weigh('builtin.anchor-chairs');
    expect(w.qty).toEqual({ gusset: 24, top: 12, hole: -12 });
    close(w.kg, 279.04874366438213);
  });

  it('anchor chairs: count by OD class, ≤ bounds inclusive (rules.supports SKIRT ANCHOR CHAIRS)', () => {
    const n = (od: number) => weigh('builtin.anchor-chairs', {}, { 'shell.OD': od }).qty.top;
    expect([n(800), n(1000), n(1000.5), n(2000), n(2500), n(3000), n(3001), n(6000)]).toEqual([
      4, 4, 8, 8, 12, 12, 16, 16,
    ]);
    // An entered count wins over the table.
    expect(weigh('builtin.anchor-chairs', { n_chairs: 6 }).qty.top).toBe(6);
  });

  it('leg set: 4 × NPS 6 Sch 40 × 1500 + base plates; bracing only when entered', () => {
    // kg/m = π·7850·(168.275 − 7.112)·7.112·1e-6 = 28.266798 kg/m; legs 4 × 1.5 × 28.266798 = 169.600790
    // base 0.25 × 0.25 × 0.02 × 7850 = 9.8125 × 4 = 39.25;  Σ = 208.850790 kg
    const w = weigh('builtin.leg-set');
    expect(w.qty).toEqual({ leg: 4, base: 4, brace: 0 });
    close(w.kg, 208.85078998749336);
    // + 6000 mm of NPS 2 Sch 40 bracing: π·7850·(60.325 − 3.9116)·3.9116·1e-6 = 5.441748 kg/m × 6 = 32.650... kg
    const kgPerM2 = PI * 7850 * (60.325 - 3.9116) * 3.9116 * 1e-6;
    const b = weigh('builtin.leg-set', { L_brace: 6000 });
    expect(b.qty.brace).toBe(1);
    close(b.kg, 208.85078998749336 + 6 * kgPerM2);
  });

  it('support lugs: 4 lugs × (2 gussets + base + top) = 110.528 kg', () => {
    // gusset 0.2 × 0.3 × 0.016 × 7850 = 7.536 × 8 = 60.288; base 0.25 × 0.2 × 0.02 × 7850 = 7.85 × 4 = 31.4
    // top 0.25 × 0.15 × 0.016 × 7850 = 4.71 × 4 = 18.84; Σ = 110.528 kg
    close(weigh('builtin.support-lugs').kg, 110.528);
  });

  it('ring girder: two rings b 250 beyond OD 3000 + 20 gussets at ≤ 600 on the outer edge = 942.799 kg', () => {
    // ADR-0106. rings  od = 3000 + 2·250 = 3500, id = 3000, t 20:
    //        π/4·(3500² − 3000²) = π/4·3 250 000 = 2 552 544.031 mm² × 0.020 m × 1e-6 × 7850 = 400.749413 kg × 2
    //                                                                                  = 801.498826
    //   gussets qty = 4·ceil(π·3500/(4·600)) = 4·ceil(4.581489) = 20; 0.25 × 0.3 × 0.012 × 7850 = 7.065 × 20 = 141.3
    //   web    qty = web = 0 (open girder)
    //   Σ = 801.498826 + 141.3 = 942.798826 kg
    const w = weigh('builtin.ring-girder');
    expect(w.qty).toEqual({ ring: 2, gusset: 20, web: 0 });
    close(w.kg, 942.798825747096);
    expect(w.expansion.basis).toContain(
      'gusset.qty = if(n_g > 0, n_g, 4*ceil(PI*(D + 2*b)/(4*s_g))) = if(0 > 0, 0, 4*ceil(PI*(3000 + 2*250)/(4*600))) = 20',
    );
  });

  it('ring girder: web = 1 closes a box (outer web, gussets narrowed by t_w) = 1245.686 kg', () => {
    // web    cylinder d = 3500 (OD basis), Dm = 3500 − 12 = 3488, L = h = 300, t 12:
    //        π × 3.488 × 0.3 × 0.012 × 7850 = 309.669552 kg
    //   gussets w = 250 − 12 = 238: 0.238 × 0.3 × 0.012 × 7850 = 6.72588 × 20 = 134.5176
    //   Σ = 801.498826 + 309.669552 + 134.5176 = 1245.685978 kg
    const w = weigh('builtin.ring-girder', { web: 1 });
    expect(w.qty).toEqual({ ring: 2, gusset: 20, web: 1 });
    close(w.kg, 1245.685978212977);
  });

  it('ring girder: gusset count follows the OD (multiples of 4); an entered n_g wins', () => {
    // 4·ceil(π·(OD + 500)/2400): OD 1000 → ceil(1.963) = 2 → 8; 2000 → ceil(3.272) → 16; 6000 → ceil(8.508) → 36
    const n = (od: number) => weigh('builtin.ring-girder', {}, { 'shell.OD': od }).qty.gusset;
    expect([n(1000), n(2000), n(3000), n(6000)]).toEqual([8, 16, 20, 36]);
    // n_g 16 at OD 3000: 801.498826 + 16 × 7.065 = 914.538826 kg
    const fixed = weigh('builtin.ring-girder', { n_g: 16 });
    expect(fixed.qty.gusset).toBe(16);
    close(fixed.kg, 914.538825747096);
  });
});

describe('attachments', () => {
  it('lifting lugs: 2 × (lug − hole + pad of shell t) = 38.297 kg', () => {
    // lug 0.2 × 0.25 × 0.025 × 7850 = 9.8125; hole π/4·0.06² × 0.025 × 7850 = 0.554884; pad 0.3 × 0.35 × 0.012 × 7850 = 9.891
    // 2 × (9.8125 − 0.554884 + 9.891) = 2 × 19.148616 = 38.297232 kg
    close(weigh('builtin.lifting-lug').kg, 38.29723239511941);
  });

  it('tailing lug: lug − hole + base = 33.241 kg', () => {
    // 0.25 × 0.3 × 0.03 × 7850 = 17.6625; hole π/4·0.07² × 0.03 × 7850 = 0.906310; base 0.35 × 0.3 × 0.02 × 7850 = 16.485
    // 17.6625 − 0.906310 + 16.485 = 33.241190 kg
    close(weigh('builtin.tailing-lug').kg, 33.241189789347516);
  });

  it('trunnions: 2 × (NPS 12 XS × 300 + cap Ø400 × 20 + pad 600² × shell t) = 165.754 kg', () => {
    // kg/m = π·7850·(323.85 − 12.7)·12.7·1e-6 = 97.452516; stub 0.3 × 97.452516 × 2 = 58.471510
    // cap π/4·0.4² × 0.02 × 7850 = 19.729202 × 2 = 39.458404; pad 0.6 × 0.6 × 0.012 × 7850 = 33.912 × 2 = 67.824
    // Σ = 58.471510 + 39.458404 + 67.824 = 165.753913 kg
    close(weigh('builtin.trunnion').kg, 165.75391327954355);
  });

  it('clip: 100 × 150 × 10 = 1.1775 kg', () => {
    // 0.1 × 0.15 × 0.01 × 7850 = 1.1775
    close(weigh('builtin.clip').kg, 1.1775);
  });

  it('insulation support ring on the shell OD: 22.565 kg', () => {
    // od = 3000 + 2·50 = 3100, id 3000, t 6: π/4·(3100² − 3000²) = π/4·610 000 = 479 092.880 mm²
    // × 0.006 × 1e-6 × 7850 = 22.565275 kg
    close(weigh('builtin.insulation-support-ring').kg, 22.565274632572088);
  });
});

describe('internals (KERNEL §5)', () => {
  it('tray and packing support rings: annulus inside the shell ID, 60 × 10 → 43.148 kg', () => {
    // od = 2976, id = 2976 − 120 = 2856: π/4·(2976² − 2856²) = π/4·(8 856 576 − 8 156 736) = π/4·699 840
    // = 549 653.051 mm² × 0.010 × 1e-6 × 7850 = 43.147764 kg
    close(weigh('builtin.tray-support-ring').kg, 43.14776447775751);
    close(weigh('builtin.packing-support-ring').kg, 43.14776447775751);
  });

  it('vortex breaker at NPS 4: two plates 203.2 × 101.6 × 6 = 1.945 kg', () => {
    // w = 2·4·25.4 = 203.2, h = 101.6: 0.2032 × 0.1016 × 0.006 × 7850 = 0.972385 kg × 2 = 1.944770 kg
    close(weigh('builtin.vortex-breaker').kg, 1.9447703040000002);
  });

  it('internal dome: sphere zone R = 2976 + 5, from Ø300 to Ø2976 → 579.541 kg', () => {
    // R = 1.0·2976 + 10/2 = 2981; h = √(2981² − 150²) − √(2981² − 1488²) = 2977.223 − 2583.063 = 394.160215 mm
    // A = 2π·2981·394.160215 = 7 382 552.4 mm² × 0.010 × 1e-6 × 7850 = 579.541163 kg
    close(weigh('builtin.internal-dome').kg, 579.5411627678324);
  });
});

describe('nozzles and exchangers (KERNEL §3, §6)', () => {
  it('davit: NPS 2 XS × (1200 + 700) + two brackets = 17.041 kg', () => {
    // kg/m = π·7850·(60.325 − 5.5372)·5.5372·1e-6 = 7.481585; × 1.9 = 14.215011
    // brackets 0.15 × 0.1 × 0.012 × 7850 = 1.413 × 2 = 2.826; Σ = 17.041011 kg
    close(weigh('builtin.davit').kg, 17.041011073403524);
  });

  it('floating-head cover at shell ID 2976: flange ring + dish = 1247.403 kg', () => {
    // flange od = 2976 − 20 = 2956, id = 2956 − 200 = 2756, t 60:
    //   π/4·(2956² − 2756²) = π/4·1 142 400 = 897 228.242 mm² × 0.060 × 1e-6 × 7850 = 422.599504 kg
    // dish R = 0.8·2976 + 8 = 2388.8, cap to Ø2756: h = 2388.8 − √(2388.8² − 1378²) = 2388.8 − 1951.277 = 437.523126
    //   A = 2π·2388.8·437.523126 = 6 566 902.0 mm² × 0.016 × 1e-6 × 7850 = 824.803151 kg
    // Σ = 1247.402655 kg
    close(weigh('builtin.floating-head-cover').kg, 1247.4026545231209);
  });

  it('backing ring: same annulus as the cover flange = 422.600 kg', () => {
    close(weigh('builtin.backing-ring').kg, 422.5995039385304);
  });

  it('expansion joint: 2 convolutions developed at OD + h → 148.179 kg', () => {
    // L = 2·(2·75 + π·60/2) = 2·(150 + 94.247780) = 488.495559 mm; cylinder d = 3000 + 75 − 4 = 3071 (ID basis)
    // Dm = 3071 + 4 = 3075; A = π·3075·488.495559 = 4 719 017.5 mm² × 0.004 × 1e-6 × 7850 = 148.178523 kg
    close(weigh('builtin.expansion-joint').kg, 148.17852277703972);
  });
});

describe('end to end: a built-in part on an equipment (KERNEL §16.3 supports builder)', () => {
  it('evaluates builtin.saddle-set from env.parts.builtin bound to the drum shell', () => {
    // drumBody: shell 2000 ID × 12 → shell.OD 2024, shell.t 12. t = 12, k_chord 0.866025.
    //   wear  π·2036·120/360 = 2132.094 mm × 0.3·2024 = 607.2 → 2.132094 × 0.6072 × 0.012 × 7850 = 121.951... × 2
    //   web   0.866025·2024 = 1752.8346 × 607.2 → 1.7528346 × 0.6072 × 0.012 × 7850 = 100.257... × 2
    //   base  same as web × 2
    //   ribs  2·2·(floor(1752.8346/500) + 1) = 16 × (607.2 − 12)/2 = 297.6 × 607.2 × 12
    // Computed below from these same steps, independent of the kernel.
    const t = 12;
    const D = 2024;
    const plate = (w: number, h: number) => (w / 1000) * (h / 1000) * (t / 1000) * 7850;
    const wear = plate((PI * (D + t) * 120) / 360, 0.3 * D) * 2;
    const web = plate(0.866025 * D, 0.3 * D) * 2;
    const ribs = plate((0.3 * D - t) / 2, 0.3 * D) * 16;
    const expected = wear + 2 * web + ribs;

    const SUP = uid('5b');
    const eq = equipment({
      id: uid('e7'),
      type: 'vessel-horizontal',
      body: drumBody(),
      supports: [{ id: SUP, part: { partId: 'builtin.saddle-set', partVersion: '1.0.0', qty: 1 } }],
    });
    const env = {
      materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
      parts: { builtin: [...PARTS.values()] },
    };
    const { result } = evaluateEquipment(createEvaluationContext(project([eq]), env), eq);
    const line = result.lines.find((l) => l.sourceId === SUP)!;
    expect(line.category).toBe('support');
    close(line.finishedKg, expected);
    expect(result.parts?.find((p) => p.lineId === line.id)).toMatchObject({
      partId: 'builtin.saddle-set',
      partVersion: '1.0.0',
      layer: 'builtin',
    });
    expect(result.diagnostics.filter((d) => d.sourceId?.startsWith(SUP))).toEqual([]);
  });

  it('an installed pack the project uses overrides a support default: chairs table → 6 anchor chairs (M4 acceptance)', () => {
    // drumBody shell.OD = 2024 → built-in table `chairs` row 2000.001 → n_chairs 12 → 279.048744 kg (as above).
    // The pack's `chairs` table (row 0 → n_chairs 6) replaces the part's table of that name (KERNEL §15.4):
    //   gusset 0.15 × 0.3 × 0.02 × 7850 = 7.065 kg × 12          =  84.78
    //   top    0.2 × 0.2 × 0.03 × 7850 = 9.42 kg × 6             =  56.52
    //   hole   π/4·0.04² × 0.03 × 7850 = 0.295938 kg × −6        =  −1.775628
    //   Σ = 84.78 + 56.52 − 1.775628                              = 139.524372 kg
    const SUP = uid('5c');
    const eq = equipment({
      id: uid('e8'),
      type: 'vessel-horizontal',
      body: drumBody(),
      supports: [{ id: SUP, part: { partId: 'builtin.anchor-chairs', partVersion: '1.0.0', qty: 1 } }],
    });
    const pack = {
      id: 'acme-chairs',
      name: 'ACME anchor chairs',
      version: '1.0.0',
      parts: [],
      tables: [
        { name: 'chairs', keyInput: 'D', mode: 'step' as const, rows: [{ key: 0, values: { n_chairs: 6 } }] },
      ],
      attribution: 'Test fixture, no real company standard.',
    };
    const env = {
      materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
      parts: { builtin: [...PARTS.values()] },
      packs: [pack],
    };
    const chairs = (doc: ReturnType<typeof project>) => {
      const { result } = evaluateEquipment(createEvaluationContext(doc, env), eq);
      return result.lines.find((l) => l.sourceId === SUP)!;
    };
    // Installed but not used by the project: the built-in default stands.
    close(chairs(project([eq])).finishedKg, 279.04874366438213);
    // Used by the project (scoped.packs): the pack's table wins, and the line names the pack.
    const used = chairs(
      project([eq], {
        scoped: {
          parts: [],
          datasetOverrides: [],
          specs: [],
          packs: [{ packId: 'acme-chairs', name: 'ACME anchor chairs', version: '1.0.0' }],
        },
      }),
    );
    close(used.finishedKg, 84.78 + 56.52 - 6 * (PI / 4) * 0.04 ** 2 * 0.03 * 7850); // 139.524372
    expect(used.provenance).toContainEqual(
      expect.objectContaining({ source: 'pack acme-chairs', layer: 'pack', rowId: 'chairs|0' }),
    );
  });
});
