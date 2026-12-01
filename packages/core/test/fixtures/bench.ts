// The 300-line benchmark fixture (docs/ROADMAP.md M1.13, docs/KERNEL.md §12, docs/TESTING.md §1): one
// equipment of parts and loose weights, evaluated by the M1.10 builders (supports, internals, attachments).
// TEST INPUTS only (made-up parts, synthetic pipe row, the materials/ test catalogue).
//
//   75 supports     SADDLE (test-saddle): 4 primitives, step table on D, expressions on bound shell inputs
//   75 internals    BENCH_PLATE: plate-rect 1000 × 1000 × 10 = 78.5 kg, shopFitted alternating
//   75 attachments  BENCH_SPOOL: pipe NPS 6 SCH 40 × 1000 L from the `pipe.b36` fixture = 7.065π kg
//   75 attachments  loose weights of 10 + i kg, operating and empty alternating
//
// The custom body has an empty lump, so the equipment evaluates to exactly 300 lines.
import {
  buildDatasetIndex,
  type Equipment,
  type EvaluationEnvironment,
  type Part,
  type ProjectDoc,
} from '../../src/index';
import { PIPE } from '../datasets/fixtures';
import { equipment, project, uid } from './evaluate';
import { BUILTIN_SPECS, FAMILIES } from './materials';
import { SADDLE } from './parts';

export const BENCH_LINES = 300;
const GROUP = BENCH_LINES / 4;

export const BENCH_PLATE: Part = {
  id: 'bench-plate',
  name: 'Bench plate',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [{ name: 'w', unit: 'mm', default: 1000 }],
  primitives: [{ id: 'p', kind: 'plate-rect', params: { w: 'w', h: 1000, t: 10 }, qty: 1 }],
  category: 'welded-internal',
  tags: [],
};

export const BENCH_SPOOL: Part = {
  id: 'bench-spool',
  name: 'Bench spool',
  version: '1.0.0',
  scope: 'builtin',
  inputs: [],
  primitives: [{ id: 'pipe', kind: 'pipe', params: { nps: '6', schedule: '40', L: 1000 }, qty: 1 }],
  category: 'piping',
  tags: [],
};

export const BENCH_ENV: EvaluationEnvironment = {
  materials: { families: FAMILIES, builtin: BUILTIN_SPECS, datasetVersion: '0.0.0-test' },
  parts: { builtin: [SADDLE, BENCH_PLATE, BENCH_SPOOL] },
  datasets: buildDatasetIndex([PIPE]).index,
};

const id = (prefix: string, i: number): string => uid(`${prefix}${i.toString(16).padStart(3, '0')}`);

export function benchEquipment(): Equipment {
  const range = Array.from({ length: GROUP }, (_, i) => i);
  return equipment({
    id: uid('be0'),
    tag: 'BENCH-300',
    supports: range.map((i) => ({
      id: id('5a', i),
      part: { partId: SADDLE.id, partVersion: SADDLE.version, qty: 1 },
    })),
    internals: range.map((i) => ({
      id: id('1a', i),
      kind: 'part' as const,
      shopFitted: i % 2 === 0,
      part: { partId: BENCH_PLATE.id, partVersion: BENCH_PLATE.version, qty: 1 },
    })),
    attachments: [
      ...range.map((i) => ({
        id: id('a0', i),
        part: { partId: BENCH_SPOOL.id, partVersion: BENCH_SPOOL.version, qty: 1 },
      })),
      ...range.map((i) => ({
        id: id('a1', i),
        loose: {
          description: `Loose ${i}`,
          kg: 10 + i,
          bucket: i % 2 === 0 ? ('operating' as const) : ('empty' as const),
        },
      })),
    ],
  });
}

export function benchProject(): ProjectDoc {
  return project([benchEquipment()]);
}
