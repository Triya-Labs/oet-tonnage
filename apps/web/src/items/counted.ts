import { BUCKETS, resolveBuckets, type Equipment, type Part, type ProjectDoc } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';

/** Which weights a part of this kind counts in on this equipment, as a sentence. */
export function countedIn(
  doc: ProjectDoc,
  equipment: Equipment,
  part: Pick<Part, 'category'>,
  siteFitted: boolean | undefined,
): string {
  const flags = resolveBuckets(
    { category: part.category, flags: siteFitted ? { shopFitted: false } : {} },
    { project: doc.settings.ruleMatrix, equipment: equipment.settingsOverride?.ruleMatrix },
  );
  const list = BUCKETS.filter((b) => flags[b]).map((b) => t(`weight.${b}` as StringKey).toLowerCase());
  return list.length > 0
    ? tf('customPart.countsIn', { list: list.join(', ') })
    : t('customPart.countsInNone');
}
