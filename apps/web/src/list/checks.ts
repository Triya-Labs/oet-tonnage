// "Still to check" of one item in the equipment list (ADR-0140): what an engineer has to fill in first, in few words,
// then the item's own list of checks (ADR-0120). That the datasheet weight differs comes after what is still missing:
// a vessel without nozzles is lighter than its datasheet for a known reason.
import type { Equipment, EquipmentResult } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import type { TableChecks } from '../store/checks';
import { tabsFor } from '../store/project';
import { equipmentChecks, type Check } from '../workbench/checks';
import { isUnsized } from './model';

const SHORT: Readonly<Record<string, StringKey>> = {
  'open|nozzles': 'list.check.nozzles',
  'open|supports': 'list.check.supports',
};

const isOpenThickness = (e: Equipment): boolean =>
  e.body.kind === 'tank'
    ? e.body.courses.some((c) => c.thickness === 0)
    : 'elements' in e.body && e.body.elements.some((x) => x.thickness === 0);

export function listChecks(
  e: Equipment,
  result: EquipmentResult | null,
  tables: readonly TableChecks[],
): string[] {
  const all = equipmentChecks(e, result, tables, tabsFor(e)[0]!);
  const words = (checks: readonly Check[]) =>
    checks.map((c) => (SHORT[c.key] ? t(SHORT[c.key]!) : c.message));
  const pasted = all.filter((c) => c.accept);
  // Without a size nothing else can be judged; only what the paste could not read is worth saying too.
  if (isUnsized(e)) return [...new Set([t('list.check.sizes'), ...words(pasted)])];
  const compared = new Set(
    (result?.diagnostics ?? []).filter((d) => d.code === 'stated.difference').map((d) => d.message),
  );
  const rest = all.filter((c) => !c.accept && !compared.has(c.message));
  const noConditions =
    isOpenThickness(e) && (e.design?.pressureMPa === undefined || e.design.tempC === undefined);
  const noLiquid = e.body.kind !== 'custom' && e.liquids.length === 0;
  return [
    ...new Set([
      ...(noConditions ? [t('list.check.conditions')] : []),
      ...words(pasted),
      ...words(rest.filter((c) => c.level === 'error')),
      ...words(rest.filter((c) => SHORT[c.key])),
      ...(noLiquid ? [t('list.check.liquid')] : []),
      ...words(rest.filter((c) => c.level === 'warning')),
      ...words(all.filter((c) => compared.has(c.message))),
      ...words(rest.filter((c) => c.level === 'open' && !SHORT[c.key])),
    ]),
  ];
}
