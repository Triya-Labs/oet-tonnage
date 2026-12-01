// Exchanger sides and bundle (docs/KERNEL.md §6.6, ADR-0063, PRD §9.4/§9.6): which elements hold the shell-side
// and which the tube-side fluid, which lines make up the bundle (pulled for maintenance, rigged as one lift), and
// where each bundle line sits for liquids and hydrotest. The bundle is installed during both tests (PRD §6: the
// shell side is tested with the bundle in), so its lines are displacers on their side (KERNEL §8.1): their
// material volume, or for the tubes their outside volume in the shell and for a floating tubesheet inside the
// shell cover its whole disc. Pure: no weights or volumes of elements here; evaluate/ builds the compartments.
import type { LiquidSide } from '../buckets/liquids';
import type { BuiltItem } from '../evaluate/builders';
import type { ExchangerBody } from '../model/equipment';
import { baffleLineId } from './baffles';
import { BUNDLE_LINE, type BundleLineKey } from './hardware';
import { parseTema } from './tema';
import { tubeLineId, tubesheetLineId, type ExchangerTubeGeometry } from './tubes';

/** Element indices of each side, front → rear (DATA-MODEL §3 order). */
export interface ExchangerSideElements {
  /** Before the first `shell`: front cover/bonnet and channel (tube side). */
  front: number[];
  /** From the first to the last `shell`, cones and spools between included (shell side). */
  shell: number[];
  /** After the last `shell`: rear channel and cover, shell cover, or the U-tube rear head. */
  rear: number[];
  /** Rear S, T, U (shell cover, U head) → `shell`; L, M, N, P, W (rear channel) → `tube`. */
  rearSide: LiquidSide;
}

/**
 * Splits an exchanger's elements by side (KERNEL §6.6): elements before the first `shell` element are the front
 * head (tube side); the first to the last `shell` the shell side; the rest the rear head, on the shell side for
 * rear S and T (shell cover around the floating head) and U (the head beyond the U-bends), else the tube side
 * (rear channel). An unknown rear letter follows the tubes: U-tubes → shell, straight → tube. `undefined` without
 * a `shell` element.
 */
export function exchangerSideElements(body: ExchangerBody): ExchangerSideElements | undefined {
  const first = body.elements.findIndex((e) => e.type === 'shell');
  if (first < 0) return undefined;
  let last = first;
  body.elements.forEach((e, i) => {
    if (e.type === 'shell') last = i;
  });
  const idx = (from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
  const rear = parseTema(body.tema).rear;
  const rearSide: LiquidSide =
    rear === undefined
      ? body.tubes.uTube
        ? 'shell'
        : 'tube'
      : rear === 'S' || rear === 'T' || rear === 'U'
        ? 'shell'
        : 'tube';
  return {
    front: idx(0, first),
    shell: idx(first, last + 1),
    rear: idx(last + 1, body.elements.length),
    rearSide,
  };
}

/**
 * Outside volume of the tubes on the shell side, m³ (KERNEL §6.6): N·π/4·OD²·(straight + bend − legs·Σ t_ts),
 * the length inside the tubesheets taken off (a straight tube passes each tubesheet once, a U-tube's two legs the
 * one stationary tubesheet), floored at 0.
 */
export function tubeOutsideInShellM3(tubes: ExchangerTubeGeometry, tubesheetThicknessMm: number): number {
  const len = Math.max(0, tubes.straightMm + tubes.bendMm - tubes.legs * tubesheetThicknessMm);
  return (tubes.count * (Math.PI / 4) * tubes.odMm ** 2 * len) / 1e9;
}

/** Tube-side volume inside the tubes, m³ (KERNEL §6.6): N·π/4·(OD − 2·wall)²·(straight + bend), over the whole length. */
export function tubeBoreM3(tubes: ExchangerTubeGeometry): number {
  const id = tubes.odMm - 2 * tubes.wallMm;
  return (tubes.count * (Math.PI / 4) * Math.max(0, id) ** 2 * (tubes.straightMm + tubes.bendMm)) / 1e9;
}

const SHELL_SIDE_HARDWARE: readonly BundleLineKey[] = [
  'tieRods',
  'impingement',
  'longitudinalBaffle',
  'floatingHead',
  'backingRing',
];

/**
 * Marks the bundle among the body items (KERNEL §6.6, ADR-0063) and returns its line ids in item order. Bundle =
 * tubes, every tubesheet, baffles, tie rods and spacers, partition plates, impingement plate, longitudinal baffle,
 * floating head cover and backing ring (not the expansion joint, which is part of the shell). Each bundle line
 * except the tubesheets between channel and shell is flagged `installedDuringTest` and placed on its side, so it
 * displaces that side's liquid and test water (KERNEL §8.1): partition plates the tube side, the rest the shell
 * side; tubes by their outside volume in the shell (`displacementM3`); a floating tubesheet of rear S/T (inside
 * the shell cover) by its whole disc π/4·OD²·t. `levelRangeMm` (the shell side's level range) makes a part fill
 * submerge them linearly. Items are copied, never mutated.
 */
export function placeBundleItems(
  equipmentId: string,
  body: ExchangerBody,
  items: readonly BuiltItem[],
  options: {
    tubes?: ExchangerTubeGeometry | undefined;
    levelRangeMm?: { from: number; to: number } | undefined;
  },
): { items: BuiltItem[]; bundleLineIds: string[] } {
  const eq = equipmentId;
  const side = new Map<string, LiquidSide>();
  for (const k of SHELL_SIDE_HARDWARE) side.set(`${eq}:${BUNDLE_LINE[k]}`, 'shell');
  side.set(`${eq}:${BUNDLE_LINE.partitionPlates}`, 'tube');
  side.set(baffleLineId(eq), 'shell');
  const tubesId = tubeLineId(eq);
  side.set(tubesId, 'shell');
  const sheetIds = body.tubesheets.map((_, i) => tubesheetLineId(eq, i));
  const rear = parseTema(body.tema).rear;
  const floatingInShell = rear === 'S' || rear === 'T';
  const sumT = body.tubesheets.reduce((a, s) => a + s.thickness, 0);

  const bundleLineIds: string[] = [];
  const out = items.map((item): BuiltItem => {
    const id = 'line' in item ? item.line.id : item.part.id;
    const sheet = sheetIds.indexOf(id);
    if (!side.has(id) && sheet < 0) return item;
    bundleLineIds.push(id);
    let displacementM3: number | undefined;
    if (id === tubesId && options.tubes) displacementM3 = tubeOutsideInShellM3(options.tubes, sumT);
    if (sheet >= 0) {
      const s = body.tubesheets[sheet]!;
      if (!(floatingInShell && s.type === 'floating') || !('line' in item)) return item;
      const od = item.line.primitives.find((p) => p.id === `${id}:plate`)?.params['d'];
      if (typeof od !== 'number') return item;
      displacementM3 = ((Math.PI / 4) * od ** 2 * s.thickness) / 1e9;
    }
    const placement = {
      side: side.get(id) ?? 'shell',
      ...(options.levelRangeMm ? { levelRangeMm: options.levelRangeMm } : {}),
      ...(displacementM3 === undefined ? {} : { displacementM3 }),
    };
    if ('line' in item)
      return {
        ...item,
        ...placement,
        line: { ...item.line, flags: { ...item.line.flags, installedDuringTest: true } },
      };
    return {
      ...item,
      ...placement,
      part: { ...item.part, flags: { ...item.part.flags, installedDuringTest: true } },
    };
  });
  return { items: out, bundleLineIds };
}
