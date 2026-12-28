// The steel sections of the data book under a plain text field: `<input list={id}>` with this list beside it.
import { useMemo } from 'react';
import { sectionOptions } from '../library/sections';
import { tablesInUse } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';
import { selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';

export function SectionList({ id }: { id: string }) {
  const env = useEvaluationStore((s) => s.env);
  const doc = useProjectStore(selectDoc);
  const defaultUnits = useUiStore((s) => s.defaultUnitSystem);
  const units = doc?.unitSystem ?? defaultUnits;
  const tables = tablesInUse(env, doc?.scoped.datasetOverrides);
  const options = useMemo(() => sectionOptions(tables, units), [tables, units]);
  return (
    <datalist id={id}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.detail}
        </option>
      ))}
    </datalist>
  );
}
