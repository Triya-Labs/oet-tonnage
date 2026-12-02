import { useMemo, useState } from 'react';
import type { UnitSystem } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { EditableTable } from '../components/table';
import {
  blankNozzle,
  sampleColumns,
  sampleIds,
  sampleNozzles,
  type SampleNozzle,
} from '../components/table/sample';
import styles from './TableLab.module.css';

const nextId = sampleIds('lab');

/** Sample nozzle table with theme, unit-system and density switches. */
export function TableLab() {
  const [rows, setRows] = useState<SampleNozzle[]>(sampleNozzles);
  const [dark, setDark] = useState(() => document.documentElement.dataset['theme'] === 'dark');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('metric');
  const [comfortable, setComfortable] = useState(false);
  const columns = useMemo(() => sampleColumns(unitSystem), [unitSystem]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('lab.title')}</h1>
        <p className={styles.hint}>{t('lab.hint')}</p>
        <div className={styles.controls}>
          <label>
            <input
              type="checkbox"
              checked={dark}
              onChange={(e) => {
                setDark(e.target.checked);
                document.documentElement.dataset['theme'] = e.target.checked ? 'dark' : 'light';
              }}
            />
            {t('lab.theme')}
          </label>
          <label>
            <input
              type="checkbox"
              checked={unitSystem === 'imperial'}
              onChange={(e) => setUnitSystem(e.target.checked ? 'imperial' : 'metric')}
            />
            {t('lab.imperial')}
          </label>
          <label>
            <input type="checkbox" checked={comfortable} onChange={(e) => setComfortable(e.target.checked)} />
            {t('lab.comfortable')}
          </label>
        </div>
      </header>
      <main className={styles.main}>
        <EditableTable<SampleNozzle>
          label={t('lab.tableLabel')}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          createRow={() => blankNozzle(nextId())}
          duplicateRow={(r) => ({ ...r, id: nextId() })}
          onChange={setRows}
          density={comfortable ? 'comfortable' : 'default'}
        />
      </main>
    </div>
  );
}
