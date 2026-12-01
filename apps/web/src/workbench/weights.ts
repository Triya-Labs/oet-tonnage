import type { StringKey } from '../app/i18n';

/** The five weights, in the order every panel and report prints them (PRD §6). */
export const WEIGHT_KINDS = [
  { id: 'fabrication', label: 'weight.fabrication' },
  { id: 'empty', label: 'weight.empty' },
  { id: 'operating', label: 'weight.operating' },
  { id: 'shopHydro', label: 'weight.shopHydro' },
  { id: 'siteHydro', label: 'weight.siteHydro' },
] as const satisfies readonly { id: string; label: StringKey }[];
