// Leg sections of the support screen (M9 step 2): the steel sections and pipes a leg can be made from, read from the
// section and pipe datasets, and what a pick writes on the row. A pick is a layout decision of the engineer; the kernel
// only reports the load on it (KERNEL §4.2).
import {
  createDatasetResolver,
  pipeKgPerM,
  type DatasetIndex,
  type PartInstance,
  type PartUseResult,
} from '@oet/tonnage-core';
import { withInput } from './sheet';

export type LegKind = 'angle' | 'channel' | 'beam' | 'hollow' | 'pipe';
export const LEG_KINDS: readonly LegKind[] = ['angle', 'channel', 'beam', 'hollow', 'pipe'];
export type SectionRegion = 'is' | 'eu' | 'us';
const TABLES: readonly { dataset: string; region: SectionRegion }[] = [
  { dataset: 'section.is', region: 'is' },
  { dataset: 'section.is-hollow', region: 'is' },
  { dataset: 'section.eu', region: 'eu' },
  { dataset: 'section.us', region: 'us' },
];

export interface SectionChoice {
  name: string;
  region: SectionRegion;
  kind: Exclude<LegKind, 'pipe'>;
  kgPerM: number;
}

export interface PipeChoice {
  /** Decimal NPS as the part stores it. */
  nps: number;
  label: string;
  odMm: number;
  kgPerM: number;
}

const kindOf = (series: string): SectionChoice['kind'] =>
  /hollow$/i.test(series)
    ? 'hollow'
    : /^(ISA|L)\b/.test(series)
      ? 'angle'
      : /^(ISJC|ISLC|ISMCP?|UPN|C|MC)$/.test(series)
        ? 'channel'
        : 'beam';

/** `ISA 50X50X6` before `ISA 100X100X6`. */
export const bySize = new Intl.Collator('en', { numeric: true });

/** Every section of the Indian, European and US tables, series by series, small sizes first. */
export function sectionChoices(index: DatasetIndex | undefined): SectionChoice[] {
  if (!index) return [];
  const resolver = createDatasetResolver(index);
  return TABLES.flatMap(({ dataset, region }) => {
    const series = new Map<string, SectionChoice[]>();
    for (const r of resolver.rows(dataset)) {
      const kgPerM = r.values['kgPerM'];
      if (typeof kgPerM !== 'number') continue;
      const name = String(r.values['series']);
      if (!series.has(name)) series.set(name, []);
      series.get(name)!.push({ name: r.key, region, kind: kindOf(name), kgPerM });
    }
    return [...series.values()].flatMap((list) => list.sort((x, y) => bySize.compare(x.name, y.name)));
  });
}

const npsNumber = (label: string): number =>
  label.split('-').reduce((sum, p) => {
    const [a, b] = p.split('/').map(Number);
    return sum + (b === undefined ? a! : a! / b);
  }, 0);

/** Sch 40 pipes from NPS 1 up. Weights per metre are for carbon steel, to compare sizes in the list. */
export function pipeChoices(index: DatasetIndex | undefined): PipeChoice[] {
  if (!index) return [];
  return createDatasetResolver(index)
    .rows('pipe.b36')
    .filter((r) => r.key.endsWith('|40'))
    .map((r) => {
      const label = String(r.values['nps'] ?? r.key.split('|')[0]);
      const od = Number(r.values['odMm']);
      return {
        nps: npsNumber(label),
        label,
        odMm: od,
        kgPerM: pipeKgPerM(od, Number(r.values['wallMm']), 7850),
      };
    })
    .filter((p) => p.nps >= 1)
    .sort((a, b) => a.nps - b.nps);
}

export type LegNow =
  | { kind: 'pipe'; nps: number; pipe: PipeChoice | undefined; typed: boolean }
  | { kind: Exclude<LegKind, 'pipe'>; section: string; choice: SectionChoice | undefined; typed: boolean }
  | { kind: 'own'; kgPerM: number; typed: true };

/** What the legs are made from now: an own section, a pipe or a steel section, typed or automatic. */
export function legNow(
  instance: PartInstance,
  use: PartUseResult | undefined,
  sections: readonly SectionChoice[],
  pipes: readonly PipeChoice[],
  defaultSection: string,
): LegNow {
  const own = instance.inputValues?.['kg_m'] ?? 0;
  if (own > 0) return { kind: 'own', kgPerM: own, typed: true };
  const picked = instance.sections?.['section'];
  const typedNps = instance.inputValues?.['NPS_leg'];
  const input = use?.inputs.find((i) => i.name === 'NPS_leg');
  const autoNps = input ? (input.source === 'entered' ? (input.auto ?? 0) : input.value) : 0;
  const nps = typedNps ?? (picked === undefined ? autoNps : 0);
  if (nps > 0)
    return { kind: 'pipe', nps, pipe: pipes.find((p) => p.nps === nps), typed: typedNps !== undefined };
  const resolved = use?.sections?.find((s) => s.name === 'section');
  const automatic = resolved?.source === 'entered' ? resolved.auto : resolved?.value;
  const section = picked ?? automatic ?? defaultSection;
  const choice = sections.find((s) => s.name === section);
  return { kind: choice?.kind ?? 'beam', section, choice, typed: picked !== undefined };
}

const clear = (p: PartInstance): PartInstance => {
  const { sections: _drop, ...rest } = withInput(withInput(p, 'NPS_leg', undefined), 'kg_m', undefined);
  return rest;
};

/** The row with this section, with this pipe, or (`undefined`) back to the automatic leg. */
export const withLeg = (
  p: PartInstance,
  leg: { section: string } | { nps: number } | undefined,
): PartInstance => {
  const base = clear(p);
  if (!leg) return base;
  return 'nps' in leg ? withInput(base, 'NPS_leg', leg.nps) : { ...base, sections: { section: leg.section } };
};

/**
 * First pick when the engineer changes what the legs are made from: the lightest of that kind that weighs at least as
 * much per metre as the leg now, else the heaviest. Equal angles before unequal ones, square before other hollow ones. Indian sections in metric
 * projects, US sections in imperial ones.
 */
export function likeForLike(
  kind: LegKind,
  now: LegNow,
  sections: readonly SectionChoice[],
  pipes: readonly PipeChoice[],
  region: SectionRegion,
): { section: string } | { nps: number } | undefined {
  const kgPerM =
    now.kind === 'own' ? now.kgPerM : ((now.kind === 'pipe' ? now.pipe : now.choice)?.kgPerM ?? 0);
  const best = <T extends { kgPerM: number }>(list: readonly T[]): T | undefined => {
    const up = [...list].sort((a, b) => a.kgPerM - b.kgPerM);
    return up.find((x) => x.kgPerM >= kgPerM) ?? up[up.length - 1];
  };
  if (kind === 'pipe') {
    const p = best(pipes);
    return p && { nps: p.nps };
  }
  const equal = (s: SectionChoice) => {
    const m = /^(?:ISA|L) ?([\d./-]+)X([\d./-]+)X/.exec(s.name);
    return !m || m[1] === m[2];
  };
  const square = (s: SectionChoice) => s.kind !== 'hollow' || s.name.startsWith('SHS');
  const ofKind = sections.filter((x) => x.kind === kind && equal(x) && square(x));
  const near = ofKind.filter((x) => x.region === region);
  const s = best(near.length > 0 ? near : ofKind);
  return s && { section: s.name };
}
