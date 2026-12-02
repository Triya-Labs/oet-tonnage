// S table viewer/editor (PRD §15, §8.11, ADR-0089): the allowable stresses the quick-thickness helper reads, one
// spec at a time. Edits are project-layer dataset overrides (`scoped.datasetOverrides`), so they travel with the
// project and show their layer; Reset on a row restores the table value (or removes a row the user added).
// Self-contained: it reads the dataset resolver itself and touches only `setDatasetOverrides`.
import { STRESS_DATASET, type DatasetOverride, type ProjectDoc } from '@oet/tonnage-core';
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { tf } from '../components/table/text';
import { useEvaluationStore } from '../store/evaluation';
import { newId, useProjectStore } from '../store/project';
import styles from './SettingsTab.module.css';
import {
  datasetResolverFor,
  defaultTempLabel,
  overrideValues,
  stressColumns,
  stressKey,
  stressRows,
  stressSpecNames,
  withStressOverride,
  type StressRow,
} from './stressTable';
import { parseStressMpa, parseTempC } from './thicknessHelper';

const ROW_H = 28;

export function StressTableSection({ doc }: { doc: ProjectDoc }) {
  const env = useEvaluationStore((s) => s.env);
  const setOverrides = useProjectStore((s) => s.setDatasetOverrides);
  const overrides = doc.scoped.datasetOverrides;
  const specId = useId();
  const resolver = useMemo(() => datasetResolverFor(env, overrides), [env, overrides]);
  // The rows as they would be without this project's own overrides: what Reset returns to and what an edit is
  // compared with, so only real differences are stored.
  const below = useMemo(
    () =>
      datasetResolverFor(
        env,
        overrides.filter((o) => o.dataset !== STRESS_DATASET),
      ),
    [env, overrides],
  );
  const specs = useMemo(() => stressSpecNames(resolver), [resolver]);
  const [picked, setPicked] = useState('');
  const spec = specs.includes(picked) ? picked : (specs[0] ?? '');
  const rows = useMemo(() => (spec ? stressRows(resolver, below, spec) : []), [resolver, below, spec]);
  const columns = useMemo(() => stressColumns(), []);

  const [add, setAdd] = useState({ spec: '', tempC: '', stress: '' });
  const [addErrors, setAddErrors] = useState<Record<string, string>>({});

  const apply = (next: readonly StressRow[], change: TableChange) => {
    const ids =
      change.type === 'edit' || change.type === 'delete'
        ? [change.rowId]
        : change.type === 'paste'
          ? change.rowIds
          : [];
    let out: readonly DatasetOverride[] = overrides;
    for (const id of ids) {
      const row = change.type === 'delete' ? undefined : next.find((r) => r.id === id);
      const under = below.rows(STRESS_DATASET).find((r) => r.key === id);
      const underValues = under
        ? {
            tempC: typeof under.values.tempC === 'number' ? under.values.tempC : undefined,
            stressMPa: typeof under.values.stressMPa === 'number' ? under.values.stressMPa : undefined,
          }
        : undefined;
      const values = row ? overrideValues(underValues, { tempC: row.tempC, stressMPa: row.stressMPa }) : {};
      out = withStressOverride(out, id, values, newId);
    }
    if (out !== overrides) {
      setOverrides(out, change.type === 'edit' ? `stress:${change.rowId}:${change.columnId}` : undefined);
    }
  };

  const submitAdd = () => {
    const errs: Record<string, string> = {};
    const name = add.spec.trim() || spec;
    if (name === '') errs.spec = t('stress.addError.spec');
    const tc = parseTempC(add.tempC);
    if (!tc.ok) errs.tempC = t('stress.addError.temp');
    const s = parseStressMpa(add.stress);
    if (!s.ok) errs.stress = t('stress.addError.stress');
    const key = tc.ok ? stressKey(name, defaultTempLabel(tc.value)) : undefined;
    if (!errs.spec && !errs.tempC && key && resolver.rows(STRESS_DATASET).some((r) => r.key === key)) {
      errs.tempC = t('stress.addError.exists');
    }
    setAddErrors(errs);
    if (Object.keys(errs).length > 0 || !tc.ok || !s.ok || !key) return;
    const next = withStressOverride(overrides, key, { tempC: tc.value, stressMPa: s.value }, newId);
    setOverrides(next, `stress:add:${key}`);
    setPicked(name);
    setAdd({ spec: '', tempC: '', stress: '' });
  };

  return (
    <section className={styles.section} aria-labelledby="settings-stress" data-testid="stress-table">
      <h2 id="settings-stress" className={styles.heading}>
        {t('stress.title')}
      </h2>
      <p className={styles.hint}>{t('stress.intro')}</p>
      {specs.length === 0 ? (
        <p className={styles.hint}>{t('stress.empty')}</p>
      ) : (
        <>
          <label className={styles.inlineField} htmlFor={specId}>
            {t('stress.spec')}
            <select id={specId} value={spec} onChange={(e) => setPicked(e.target.value)}>
              {specs.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.table} style={{ height: 40 + rows.length * ROW_H + 36 }}>
            <EditableTable<StressRow>
              fixedRows
              label={tf('stress.table', { spec })}
              columns={columns}
              rows={rows}
              getRowId={(r) => r.id}
              onChange={apply}
            />
          </div>
        </>
      )}
      <form
        className={styles.addRow}
        aria-label={t('stress.addTitle')}
        onSubmit={(e) => {
          e.preventDefault();
          submitAdd();
        }}
      >
        <h3 className={styles.subheading}>{t('stress.addTitle')}</h3>
        <p className={styles.hint}>{t('stress.addHint')}</p>
        <div className={styles.addFields}>
          <label className={styles.inlineField}>
            {t('stress.addSpec')}
            <input
              type="text"
              value={add.spec}
              placeholder={spec}
              aria-invalid={addErrors.spec ? true : undefined}
              onChange={(e) => setAdd({ ...add, spec: e.target.value })}
            />
            {addErrors.spec && <span className={styles.fieldError}>{addErrors.spec}</span>}
          </label>
          <label className={styles.inlineField}>
            {t('stress.addTemp')}
            <input
              type="text"
              inputMode="decimal"
              value={add.tempC}
              aria-invalid={addErrors.tempC ? true : undefined}
              onChange={(e) => setAdd({ ...add, tempC: e.target.value })}
            />
            {addErrors.tempC && <span className={styles.fieldError}>{addErrors.tempC}</span>}
          </label>
          <label className={styles.inlineField}>
            {t('stress.addStress')}
            <input
              type="text"
              inputMode="decimal"
              value={add.stress}
              aria-invalid={addErrors.stress ? true : undefined}
              onChange={(e) => setAdd({ ...add, stress: e.target.value })}
            />
            {addErrors.stress && <span className={styles.fieldError}>{addErrors.stress}</span>}
          </label>
          <button type="submit" className={styles.addButton}>
            {t('stress.add')}
          </button>
        </div>
      </form>
    </section>
  );
}
