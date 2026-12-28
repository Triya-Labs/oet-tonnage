// Weights of the built-in attachments and internals (M9 step 5, docs/KERNEL.md §5.1), every part once, against a hand
// calculation. One vessel for all: shell ID 2000, 12 mm (OD 2024), 6000 between tangent lines, 50 mm insulation, skirt
// OD 2024 × 3000, empty 12 000 kg, 10 trays at 600, tubes 6096, nozzle NPS 6 Class 150. Each expected value is written
// from the sizes the rules give at that vessel (stated in the comment), × 7850 kg/m³; pipe rows from pipe.b36, kg/m of
// the sections from section.is and section.us. Attachment tables: the vendored attach.*-std.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDatasetIndex,
  chooseAttachment,
  compilePart,
  createDatasetResolver,
  expandPart,
  parsePart,
  primitiveGeometry,
  resolvePartInputs,
  type BindingValues,
} from '../../src/index';

const ROOT = fileURLToPath(new URL('../../../../datasets/', import.meta.url));
const json = (f: string): unknown => JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
const DATASETS = createDatasetResolver(
  buildDatasetIndex(
    ['pipe.b36.json', 'section.us.json', 'section.is.json']
      .concat(readdirSync(ROOT).filter((f) => f.startsWith('attach.')))
      .map(json),
  ).index,
);
const VESSEL: BindingValues = {
  'shell.ID': 2000,
  'shell.OD': 2024,
  'shell.t': 12,
  'body.length': 6000,
  'insulation.t': 50,
  'tubes.length': 6096,
  'trays.count': 10,
  'trays.spacing': 600,
  'skirt.OD': 2024,
  'skirt.length': 3000,
  'nozzle.NPS': 6,
  'nozzle.cls': 150,
  'equipment.emptyKg': 12000,
};

function weigh(
  id: string,
  inputValues: Record<string, number> = {},
  bindings: BindingValues = {},
  horizontal = false,
) {
  const parsed = parsePart(json(`parts/${id}.json`));
  if (!parsed.ok) throw new Error(`parts/${id}.json does not parse`);
  const compiled = compilePart(parsed.part);
  const all = { ...VESSEL, ...bindings };
  const choice = chooseAttachment({
    partId: parsed.part.id,
    base: resolvePartInputs(compiled, inputValues, all).scope,
    typed: new Set(Object.keys(inputValues)),
    horizontal,
    datasets: DATASETS,
  });
  const x = expandPart(
    compiled,
    { qty: 1, inputValues },
    { idPrefix: 'p', bindings: all, selected: choice?.selected },
  );
  const geo = x.primitives.map((p) =>
    primitiveGeometry(p, { densityKgM3: 7850, ...DATASETS.geometryResolvers() }),
  );
  expect([...x.diagnostics, ...geo.flatMap((g) => g.diagnostics)], id).toEqual([]);
  return {
    kg: geo.reduce((s, g) => s + g.finishedKg, 0),
    beyond: choice?.beyond,
    values: Object.fromEntries(x.inputs.map((i) => [i.name, i.value])),
    sources: Object.fromEntries(x.inputs.map((i) => [i.name, i.source])),
    sections: x.sections.map((s) => s.value),
  };
}

// Plain solid geometry, kg from mm.
const PI = Math.PI;
const plate = (w: number, h: number, t: number) => w * h * t * 7.85e-6;
const disc = (d: number, t: number) => plate((PI / 4) * d * d, 1, t);
const ring = (od: number, id: number, t: number) => disc(od, t) - disc(id, t);
const wall = (od: number, t: number, L: number) => plate(PI * (od - t), L, t);
const rod = (d: number, L: number) => disc(d, L);
/** Circle segment of height h, mm². */
const segment = (D: number, h: number) => {
  const r = D / 2;
  return r * r * Math.acos((r - h) / r) - (r - h) * Math.sqrt(2 * r * h - h * h);
};

type Case = [id: string, how: string, expected: number, typed?: Record<string, number>];

const CASES: Case[] = [
  // ── outside
  // spacing 1.5 × 2024 = 3036 → ⌈6000/3036⌉ − 1 = 1 ring; width 0.04 × 2024 = 81 → 90, thickness 10
  ['stiffener-ring', 'one flat ring 90 × 10', ring(2204, 2024, 10)],
  // tee: the same web and a flange 70 × 10 rolled inside Ø2204
  [
    'stiffener-ring',
    'one tee 90 × 10 + 70 × 10',
    ring(2204, 2024, 10) + plate(PI * 2214, 70, 10),
    { type: 3 },
  ],
  // angle: ISA 75X75X8 (OD above 2000), 8.9 kg/m on Ø(2024 + 75)
  ['stiffener-ring', 'one angle ring', 8.9 * PI * 2.099, { type: 2 }],
  // 12 000 × 1.5 × 9.81 / 2 = 88.29 kN a lug; pin √(2000·88.29/50π) = 33.5 → hole 45; 180 × 210 × 26; pad 280 × 230 × 12
  [
    'lifting-lug',
    'two lugs 180 × 210 × 26, hole 45',
    2 * (plate(180, 120, 26) + disc(180, 26) / 2 - disc(45, 26) + plate(280, 230, 12)),
  ],
  // the same load on one lug at half the weight; base 280 × 220 × 16
  [
    'tailing-lug',
    'one lug 180 × 210 × 26',
    plate(180, 120, 26) + disc(180, 26) / 2 - disc(45, 26) + plate(280, 220, 16),
  ],
  // 12 t is below 21.7 t: NPS 6 XS (168.275 × 10.9728) 150 long, end plate Ø220 × 12, pad 260 × 12
  ['trunnion', 'two NPS 6 stubs', 2 * (wall(168.275, 10.9728, 150) + disc(220, 12) + plate(260, 260, 12))],
  // half round: π × 2024 / 2 / 1800 = 1.77 → 2 + 1 = 3 brackets, 2 clips each
  ['platform-clips', '6 clips 100 × 200 × 12', 6 * plate(100, 200, 12)],
  ['platform-clips', '6 + 2 × 3 ladder clips', 12 * plate(100, 200, 12), { Ladder_height: 9000 }],
  // NPS 6 at 300 mm (12 in): printed bracket weight 33 lb = 14.97 kg, carries 47.9 m: one bracket on 6 m
  ['pipe-support', 'one bracket', 14.97],
  // 12 in arm, NPS 6: bars 63.5 × 12.7; clip 209.55, outer 300 − 69.85 + 38.1 = 268.25; clamp 50 × 6 on Ø172.4
  [
    'pipe-guide',
    'one guide',
    plate(63.5, 209.55, 12.7) + plate(63.5, 268.25, 12.7) + plate(PI * 172.4, 50, 6),
  ],
  // 6000 / 3683 → 2 rings Ø(2024 + 19.05) + 2 × 38.1, 9.525 thick; π × 2043.05 / 914.4 → 8 clips each, 47.625 of 8.78 kg/m
  ['insulation-support-ring', 'two flat rings', 2 * ring(2119.25, 2043.05, 9.525) + 16 * 0.047625 * 8.78],
  // π·2024·3000 / (0.866 × 457.2²) = 105.4 → 106 nuts Ø19.05 / Ø12.7 × 12.7; drip ring 50 + 38.1 wide
  [
    'fireproofing-fixings',
    '106 nuts and a drip ring',
    106 * wall(19.05, 3.175, 12.7) + ring(2200.2, 2024, 6.35),
  ],
  // OD 2024 takes the 72 in row: two openings 609.6 × 914.4, four NPS 4 vents; band 12 + 101.6 wide, 6.35 thick
  [
    'skirt-openings',
    'two banded openings and four vents',
    2 * plate(113.6, (PI * 609.6) / 2 + 2 * (914.4 - 304.8) + 609.6, 6.35) + 4 * wall(114.3, 6.0198, 112),
  ],
  // projection max(76.2, 50 + 25.4, 100) = 100; 3/16 in = 4.762
  ['nameplate-bracket', 'face and web', plate(200, 150, 4.762) + plate(100, 150, 4.762)],
  ['earthing-lug', 'two lugs 126.2 × 63.5 × 6.35', 2 * (plate(126.2, 63.5, 6.35) - disc(14, 6.35))],
  // NPS 24 Class 150: cover 24 × 25.4 × 1.35 = 823 → 825. Arm NPS 2, sleeve NPS 2-1/2: reach 412.5 + 38.1 + 31.75 = 482.35;
  // length 254 + 203.2 + 412.5 + π·254/2 + (482.35 − 254) = 1497.03
  [
    'manway-davit',
    'NPS 24 manhole',
    wall(60.325, 5.5372, 254 + 203.2 + 412.5 + PI * 127 + 228.35) +
      wall(73.025, 5.1562, 254) +
      plate(203.2, 31.75 + 38.1 + 50, 19.05) +
      rod(19.05, 300) +
      ring(76.5, 60.8, 12.7),
    { NPS: 24 },
  ],
  // NPS 24 Class 150: pin Ø31.75 × (825 − 228.6), four tabs 1-1/2 in thick with a radius of 1-7/8 in
  [
    'manway-hinge',
    'NPS 24 manhole',
    rod(31.75, 596.4) + 4 * plate(95.25, 177.8 + 38.1 + 47.625, 38.1) + rod(15.875, 304.8),
    { NPS: 24 },
  ],
  // 500 kg at 2024/2 = 1012: the 1500 lb row, NPS 8 Sch 40; pipe 1012 + 2400 + 1219.2 = 4631.2; brace NPS 3 Sch 80 572.4
  [
    'top-davit',
    'NPS 8 davit',
    wall(219.075, 8.1788, 4631.2) +
      wall(88.9, 7.62, 1.414 * 0.4 * 1012) +
      2 * plate(304.8 + 101.6 + 60, 203.2 + 120, 12.7) +
      4 * plate(304.8 / 2, 200, 12.7) +
      2 * disc(216.2, 6.35) +
      2 * rod(38.1, 101.6),
  ],
  ['nozzle-gussets', 'two gussets 90 × 160 × 10', 2 * plate(90 / 2, 160, 10)],
  // 32 bolts → 8 collars Ø36.512 on Ø25.4, 17.462 long, and 8 stud ends 25.4 long
  ['locking-studs', '8 collars', 8 * (ring(36.512, 25.4, 17.462) + rod(25.4, 25.4))],
  // cover 1200 + 2 × 102 = 1404 square; pad 2640 × 1680 less the opening; bolt 1.4 × (16 + 20 + 48) = 117.6
  [
    'cleanout-door',
    '1200 × 1200 opening',
    plate(3600, 300, 12) +
      plate(1500, 500, 12) +
      plate(4800, 102, 16) +
      plate(1404, 1404, 20) +
      plate(2640, 1680, 12) -
      plate(1200, 1200, 12) +
      46 * rod(24, 117.6),
  ],
  // ID 2000: NPS 6 Sch 80; post 1500 + arm 1250; sleeve bore 172.4 × 8 × 500
  [
    'channel-davit',
    'NPS 6 davit',
    wall(168.275, 10.9728, 2750) + wall(188.4, 8, 500) + 2 * plate(200, 150, 12) + rod(25, 500),
  ],
  // ── supports
  // mean height factor of a 120° arc: 0.5 − (sin 60°·cos 60° + π/3) / (4·sin 60°) = 0.07269; the saddle row of OD 2024 (84 in): web and base 12.7, 5 ribs 165.1, wear plate 228.6 × 9.525, base width 203.2
  [
    'stacking-saddles',
    'two positions',
    4 *
      (plate((PI * 2024) / 3 + 202.4, 228.6, 9.525) +
        plate(0.866025 * 2024, 100 + 0.07269 * 2024, 12.7) +
        plate(0.866025 * 2024, 203.2, 12.7) +
        5 * plate(165.1, 100 + 0.07269 * 2024, 12.7)),
  ],
  // max(4, …) = 4 anchors M30: the 1-1/4 in chair: gusset 107.95 × 187.325 × 9.525, top 152.4 × 107.95 × 28.575
  [
    'tank-anchors',
    'four chairs',
    4 *
      (2 * plate(107.95, 187.325, 9.525) +
        plate(152.4, 107.95, 28.575) -
        disc(36, 28.575) +
        plate(202.4, 265.9, 8)),
  ],
  // ── inside
  // blades 6 in long, 7 in high, 3.175 + 2 × 3 = 9.175 thick
  ['vortex-breaker', 'four blades', 4 * plate(152.4, 177.8, 9.175)],
  // grating box 457.2 square, 100 high: 27.5 kg/m² × 0.391912 m²; frame 50 × 6, 8 × 457.2 + 400 long
  [
    'vortex-breaker',
    'grating box',
    27.5 * (0.4572 ** 2 + 4 * 0.4572 * 0.1) + plate(50, 6, 4057.6),
    { type: 2 },
  ],
  // ring 50 × 8, one ISMC 100 (9.56 kg/m) 2000 long, 8 bars 40 × 6 × 1600
  ['demister-support', 'ring, beam and bars', ring(2000, 1900, 8) + 9.56 * 2 + 8 * plate(40, 6, 1600)],
  // half pipe OD 252.4 × 10, 5 × 152.4 = 762 long, half an end disc
  ['inlet-deflector', 'half pipe', wall(252.4, 10, 762) / 2 + disc(252.4, 10) / 2],
  ['inlet-deflector', 'plate on legs', plate(228.6, 228.6, 10) + 4 * plate(50, 10, 100), { type: 2 }],
  // 1600 long, 182.88 tapering to 45.72: area 1600 × 114.3; 2 × ⌈1600/250⌉ = 14 vanes 150 × 202.4 × 4
  ['vane-inlet', 'from plate', 2 * plate(1600, 114.3, 4) + 14 * plate(150, 202.4, 4)],
  ['vane-inlet', 'vendor weight', 85, { Vendor_weight: 85 }],
  // weir to half height is half a disc; one stiffener 75 × 10 × 900
  ['baffle-plate', 'weir', disc(2000, 8) / 2 + plate(75, 10, 900)],
  // a cut of 500 off a full disc; stiffener 0.9 × 1500
  [
    'baffle-plate',
    'baffle with a cut',
    disc(2000, 8) - plate(segment(2000, 500), 1, 8) + plate(75, 10, 1350),
    { type: 2 },
  ],
  // three posts ISA 65X65X6 (5.8 kg/m) 2400 high, 16 clamps Ø12 × 250 each, foot plates 150 × 150 × 10
  ['coil-supports', 'three posts', 3 * (5.8 * 2.4 + 16 * rod(12, 250) + plate(150, 150, 10))],
  // 2400 / 304.8 → 7 rungs, 457.2 + 2 × 177.8 + 2 × 76.2 = 965.2 long, Ø12.7 + 6
  ['ladder-rungs', 'seven rungs', 7 * rod(18.7, 965.2)],
  // π·2000·6000 / 200² = 942.5 → 943 anchors Ø8 × (160 + 50)
  ['lining-anchors', '943 anchors', 943 * rod(8, 210)],
  // NPS 1-1/2 Sch 160 (48.26 × 7.1374) 1000 long and a disc Ø48.1
  ['thermowell', 'one well', wall(48.26, 7.1374, 1000) + disc(48.1, 10)],
  // k_R 1: dome radius 2000 inside, 2005 mean; from Ø300 to Ø2000: 2π·2005·(√(2005² − 150²) − √(2005² − 1000²))
  [
    'internal-dome',
    'dome',
    plate(2 * PI * 2005 * (Math.sqrt(2005 ** 2 - 150 ** 2) - Math.sqrt(2005 ** 2 - 1000 ** 2)), 1, 10),
  ],
  // ── columns
  ['downcomer-bars', '20 bars 60 × 10 × 700', 20 * plate(60, 10, 700)],
  // no beam up to ID 2500; one typed: ISMC 100 a tray and four seat plates 150 × 150 × 12
  ['tray-beams', 'none up to 2500', 0],
  ['tray-beams', 'one a tray', 10 * (9.56 * 2 + 4 * plate(150, 150, 12)), { Beams_under_a_tray: 1 }],
  // box 1400 × 300 × 400 of 6 mm, two stiffeners 50 × 6 × (300 + 800)
  [
    'draw-off-sump',
    'sump',
    plate(1400, 300, 6) + 2 * plate(1400, 400, 6) + 2 * plate(300, 400, 6) + 2 * plate(50, 6, 1100),
  ],
  // 2000 × 2400 × 8, edge bars 60 × 10, ⌈2400/750⌉ − 1 = 3 stiffeners 75 × 10 × 1900
  ['dividing-wall', 'wall', plate(2000, 2400, 8) + 2 * plate(60, 10, 2400) + 3 * plate(75, 10, 1900)],
  // 1800 × 1200 × 10, sloped top 1.414 × 600, one stiffener
  ['reboiler-baffle', 'baffle', plate(1800, 1200, 10) + plate(1800, 848.4, 10) + plate(75, 10, 1200)],
  // ── reactors
  // ring 75 × 16, one ISMC 150 (16.8 kg/m), 51.8 + 5 kg/m² over π m²
  ['catalyst-grid', 'grid', ring(2000, 1850, 16) + 16.8 * 2 + 56.8 * PI],
  // π m² × (3 m × 750 + 0.45 m × 1330)
  ['catalyst-bed', 'bed and balls', PI * (3 * 750 + 0.45 * 1330)],
  // ⌈π / 0.04⌉ = 79 risers NPS 2 Sch 40 (60.325 × 3.9116) × 250, holes Ø59.8, caps Ø100.8 × 4; ring 60 × 12; ISMC 100
  [
    'distributor-tray',
    'deck with 79 risers',
    disc(1950, 8) +
      79 * (wall(60.325, 3.9116, 250) - disc(59.8, 8) + disc(100.8, 4)) +
      ring(2000, 1880, 12) +
      9.56 * 2,
  ],
  // deck Ø1950 × 10, chamber Ø1200 × 300, NPS 2 Sch 40 ring pipe on Ø1400
  [
    'quench-box',
    'box',
    disc(1950, 10) +
      wall(1200, 10, 300) +
      disc(1200, 10) +
      wall(60.325, 3.9116, PI * 1400) +
      ring(2000, 1880, 12),
  ],
  // basket Ø(2 × 152.4 + 100) × 303.6, a quarter open; four ribs 101.2
  [
    'outlet-collector',
    'basket',
    0.75 * wall(404.8, 10, 303.6) + disc(404.8, 10) + 4 * plate(101.2, 303.6, 10),
  ],
  // pipe Ø400 × 10 × 4800, a quarter open, 12 kg/m² screen; ⌊π·1800/200⌋ = 28 scallops Ø200 × 2 with flat backs
  [
    'centre-pipe-scallops',
    'centre pipe and 28 scallops',
    0.75 * wall(400, 10, 4800) +
      12 * PI * 0.4 * 4.8 +
      disc(400, 10) +
      (28 * 0.75 * wall(200, 2, 4800)) / 2 +
      28 * plate(200, 4800, 2),
  ],
  // 2000/12 = 166.7 → 170 × 5400 × 8; gap 30; ⌈5.4⌉ + 1 = 7 brackets (30 + 85) × 80 × 8
  ['mixing-baffles', 'four baffles', 4 * (plate(170, 5400, 8) + 7 * plate(115, 80, 8))],
  // ── exchangers
  // 5 pairs of 120 × 6 strips and 10 dummy tubes 25.4 × 2.108, 5896 long
  ['sealing-strips', '5 pairs and 10 tubes', 10 * plate(120, 6, 5896) + 10 * wall(25.4, 2.108, 5896)],
  ['bundle-slide-bars', 'two bars 100 × 12', 2 * plate(100, 12, 6096)],
  // kettle rails: ISA 75X75X8, 8.9 kg/m
  ['bundle-slide-bars', 'with rails', 2 * plate(100, 12, 6096) + 2 * 8.9 * 6.096, { Rails_in_the_shell: 2 }],
  // weir 1200 high in Ø2000: a disc less a segment of 800; gussets 360 × 600 / 2
  ['kettle-weir', 'weir', disc(2000, 12) - plate(segment(2000, 800), 1, 12) + 2 * plate(180, 600, 12)],
  // 58.86 kN a lug: pin 27.4 → hole 35; 140 × 140 × 22
  ['pulling-lugs', 'two lugs', 2 * (plate(140, 140, 22) - disc(35, 22))],
  // ── tanks (typed: tank Ø20 m, 12 m high)
  // roof Ø19 600; pontoon 0.067 × 19 600 = 1313 → 1500; 11 bulkheads; ⌈301.7/30⌉ = 11 legs NPS 3 Sch 40; 25 kg/m seal
  [
    'floating-roof',
    'single deck with pontoon',
    disc(19600, 5) +
      ring(19600, 16600, 5) +
      wall(19600, 8, 750) +
      wall(16600, 8, 750) +
      11 * plate(1500, 750, 5) +
      11 * wall(88.9, 5.4864, 2500) +
      25 * PI * 19.6,
    { Shell_ID: 20000 },
  ],
  // two decks, ⌈19 600/12 000⌉ = 2 rings of Ø11 760, 900 high; bulkheads a quarter of the diameter
  [
    'floating-roof',
    'double deck',
    2 * disc(19600, 5) +
      wall(19600, 8, 900) +
      2 * wall(11760, 5, 900) +
      11 * plate(4900, 900, 5) +
      11 * wall(88.9, 5.4864, 2500) +
      25 * PI * 19.6,
    { Shell_ID: 20000, type: 2 },
  ],
  // Ø900 × 600 deep, 10 mm; floor Ø920; ring 150 × 8
  ['bottom-sump', 'sump Ø900', wall(920, 10, 600) + disc(920, 10) + ring(1220, 920, 8), { Shell_ID: 20000 }],
  // NPS 8 STD, 12 700 long; 2 guides × 2 arms ISA 75X75X8 × 600; foot 453.2 square
  [
    'stilling-well',
    'NPS 8 well',
    wall(219.075, 8.1788, 12700) + 4 * 8.9 * 0.6 + plate(453.2, 453.2, 10),
    { Shell_height: 12000 },
  ],
  // Ø40 m: 3 chambers of 72 kg; riser NPS 4 Sch 40 × 12 m, deflector 600 × 600 × 5, 4 clips
  [
    'foam-chamber',
    'three chambers',
    3 * (72 + wall(114.3, 6.0198, 12000) + plate(600, 600, 5) + 4 * plate(100, 200, 10)),
    { Shell_ID: 40000, Shell_height: 12000 },
  ],
];

describe('built-in attachments and internals, by hand', () => {
  it.each(CASES)('%s: %s', (id, _how, expected, typed) => {
    const { kg } = weigh(id, typed);
    // 0.05 %: pipe walls and arc factors are rounded in the hand calculation.
    expect(Math.abs(kg - expected)).toBeLessThanOrEqual(Math.max(0.002, 5e-4 * Math.abs(expected)));
  });

  it('checks every part offered as an attachment or an internal', () => {
    const checked = new Set(CASES.map(([id]) => id));
    // Weighed by hand in builtin.test.ts.
    for (const id of ['clip', 'tray-support-ring', 'packing-support-ring']) checked.add(id);
    const offered = readdirSync(join(ROOT, 'parts'))
      .filter((f) => f.endsWith('.json'))
      .filter((f) => {
        const { tags } = json(`parts/${f}`) as { tags: string[] };
        return tags.includes('attachment') || tags.includes('internal');
      })
      .map((f) => f.replace(/\.json$/, ''));
    expect(offered.filter((id) => !checked.has(id))).toEqual([]);
  });

  it('his example: shell ID 4000, dome radius 8000, hole 2000, 12 mm', () => {
    // mean radius 8006: 2π·8006·(√(8006² − 1000²) − √(8006² − 2000²)) = 9.6345 m² × 12 mm × 7850 = 906 kg
    const { kg } = weigh('internal-dome', { D: 4000, R_in: 8000, d_hole: 2000, t: 12 });
    expect(kg).toBeCloseTo(
      plate(2 * PI * 8006 * (Math.sqrt(8006 ** 2 - 1000 ** 2) - Math.sqrt(8006 ** 2 - 2000 ** 2)), 1, 12),
      6,
    );
    expect(kg).toBeGreaterThan(900);
    expect(kg).toBeLessThan(915);
  });
});

describe('sizes from the attachment tables (KERNEL §5.1)', () => {
  it('pipe brackets: the next arm up, the form that needs the fewest brackets, more brackets on a long pipe', () => {
    const far = weigh('pipe-support', { Shell_to_pipe: 500 });
    expect(far.sources['kg_each']).toBe('selected');
    expect(far.values['kg_each']).toBeGreaterThan(14.97);
    const big = weigh('pipe-support', { NPS_pipe: 18, Pipe_length: 60000 });
    expect(big.values['Number_of_brackets']).toBeGreaterThan(1);
    expect(big.beyond).toBeUndefined();
    expect(weigh('pipe-support', { NPS_pipe: 24 }).beyond).toBe('the table stops at NPS 18 pipe');
  });

  it('small pipe: a single angle before the channels', () => {
    // NPS 1-1/2 at 12 in: angle L3X2X1/4 (4.1 lb/ft = 6.1 kg/m) × 304.8 = 1.86 kg against 12 kg of channels
    const w = weigh('pipe-support', { NPS_pipe: 1.5 });
    expect(w.values['type']).toBe(5);
    expect(w.kg).toBeCloseTo(6.1 * 0.3048, 1);
  });

  it('a typed size wins over the table', () => {
    const w = weigh('pipe-support', { kg_each: 40 });
    expect(w.sources['kg_each']).toBe('entered');
    expect(w.kg).toBe(40);
  });

  it('large pipe guides carry a channel', () => {
    const w = weigh('pipe-guide', { NPS_pipe: 18, Shell_to_pipe: 700 });
    expect(w.values['type']).toBe(2);
    expect(w.sections).toEqual(['C5X6.7']);
  });

  it('manhole davit and hinge by size and class, with a note beyond Class 600', () => {
    expect(weigh('manway-davit', { NPS: 24, cls: 600 }).values).toMatchObject({
      NPS_arm: 3,
      NPS_sleeve: 3.5,
    });
    expect(weigh('manway-hinge', { NPS: 24, cls: 600 }).values['Pin_dia']).toBe(50.8);
    expect(weigh('manway-hinge', { NPS: 24, cls: 900 }).beyond).toBe('the table stops at NPS 24 Class 600');
  });

  it('top davit: the first row that lifts the load at the reach', () => {
    // 450 kg at 900 mm: NPS 6; 900 kg at 1800 mm: NPS 8 Sch 80
    expect(weigh('top-davit', { Lifted_load: 450, Reach: 900 }).values).toMatchObject({
      NPS_davit: 6,
      heavy: 0,
    });
    expect(weigh('top-davit', { Lifted_load: 900, Reach: 1800 }).values).toMatchObject({
      NPS_davit: 8,
      heavy: 1,
    });
    expect(weigh('top-davit', { Lifted_load: 1500 }).beyond).toMatch(/^the table stops at 907/);
  });

  it('skirt openings: one below 60 in, two above, 2 vents on a skirt up to 30 in', () => {
    const at = (od: number) => weigh('skirt-openings', {}, { 'skirt.OD': od }).values;
    expect(at(700)).toMatchObject({ Access_openings: 1, Vents: 2 });
    expect(at(1300)).toMatchObject({ Access_openings: 1, Vents: 4, Opening_width: 457.2 });
    expect(at(3000)).toMatchObject({ Access_openings: 2, Opening_width: 762, NPS_vent: 4 });
  });

  it('insulation rings: round bars on a horizontal vessel', () => {
    // two hoops on Ø(2024 + 2 × 37.3), two bars of 6000, spacers 37.3 long every 457.2
    const spacers = Math.ceil((2 * PI * 2024 + 12000) / 457.2);
    const w = weigh('insulation-support-ring', {}, {}, true);
    expect(w.kg).toBeCloseTo(
      2 * rod(9.525, PI * 2098.6) + 2 * rod(9.525, 6000) + spacers * rod(9.525, 37.3),
      3,
    );
  });
});
