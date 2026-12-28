// Where an item sits and how often it repeats (M9 step 5, ADR-0133): reading and writing `PartInstance.repeat`, which
// always holds all three numbers, from boxes that may be blank.
import { repeatLevels, type PartInstance } from '@oet/tonnage-core';

/** Distance between levels until one is typed, mm. */
export const REPEAT_EVERY_MM = 3000;

export interface RepeatBoxes {
  /** Top level; absent when the item is at one level only. */
  to?: number;
  every: number;
  around: number;
  levels: number;
}

export function repeatOf(p: PartInstance): RepeatBoxes {
  const from = p.elevation ?? 0;
  const r = p.repeat;
  if (!r) return { every: REPEAT_EVERY_MM, around: 1, levels: 1 };
  return {
    ...(r.to > from ? { to: r.to } : {}),
    every: r.every,
    around: r.around,
    levels: repeatLevels(from, r.to, r.every),
  };
}

export function withRepeat(
  p: PartInstance,
  change: { to?: number | undefined; every?: number; around?: number },
): PartInstance {
  const now = repeatOf(p);
  const { repeat: _drop, ...rest } = p;
  const from = p.elevation ?? 0;
  const to = 'to' in change ? change.to : now.to;
  const every = change.every ?? now.every;
  const around = change.around ?? now.around;
  if (to === undefined && around === 1 && every === REPEAT_EVERY_MM) return rest;
  return { ...rest, repeat: { to: to ?? from, every, around } };
}

/** The row at another level; one that is at a single level stays at one. */
export function withLevel(p: PartInstance, elevation: number | undefined): PartInstance {
  const { elevation: _old, ...rest } = p;
  const next: PartInstance = elevation === undefined ? rest : { ...rest, elevation };
  return p.repeat && repeatOf(p).to === undefined
    ? { ...next, repeat: { ...p.repeat, to: elevation ?? 0 } }
    : next;
}

export const piecesPlaced = (p: PartInstance): number => {
  const r = repeatOf(p);
  return p.qty * r.levels * r.around;
};
