// CSV import step of the lookup-table editor (PRD §12.3 "tables are importable from CSV", ADR-0051): map
// the file's columns to the key input and the inputs they fill, see the rows and the problems, then replace
// the current table's rows or add a new table. Parsing is the kernel's (`lookupTableFromCsv`, KERNEL §15.7).
import type { LookupTable, Part } from '@oet/tonnage-core';
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { EditableTable, computedColumn, type Column } from '../components/table';
import {
  freeTableName,
  guessMapping,
  importCsv,
  rowId,
  valueNames,
  type CsvMapping,
  type TableRow,
} from './model';
import styles from './LookupTablesEditor.module.css';

const MAX_PROBLEMS = 8;

export function CsvImportPanel({
  fileName,
  text,
  part,
  current,
  onCancel,
  onImport,
}: {
  fileName: string;
  text: string;
  part: Part;
  /** The table open in the editor (the "replace" target), if any. */
  current: LookupTable | undefined;
  onCancel: () => void;
  onImport: (table: LookupTable, target: 'replace' | 'new') => void;
}) {
  const tables = useMemo(() => part.tables ?? [], [part.tables]);
  // First pass with no mapping only to read the header row.
  const headers = useMemo(() => importCsv(text, 'csv', undefined).columns.map((c) => c.header), [text]);
  const [mapping, setMapping] = useState<CsvMapping>(() => guessMapping(headers, part.inputs, current));
  const [target, setTarget] = useState<'replace' | 'new'>(current ? 'replace' : 'new');
  const [newName, setNewName] = useState(() => freeTableName(tables));
  const name = target === 'replace' && current ? current.name : newName;
  const result = useMemo(() => importCsv(text, name, mapping), [text, name, mapping]);
  const keyColId = useId();
  const keyInputId = useId();
  const modeId = useId();
  const nameId = useId();

  const previewColumns = useMemo<Column<TableRow>[]>(() => {
    if (!result.ok) return [];
    const cols: Column<TableRow>[] = [
      computedColumn<TableRow>({
        id: 'key',
        header: result.table.keyInput,
        width: 120,
        get: (r) => r.key,
        format: (v) => String(v),
        basis: () => undefined,
      }),
    ];
    for (const n of valueNames(result.table)) {
      cols.push(
        computedColumn<TableRow>({
          id: `v:${n}`,
          header: n,
          width: 110,
          get: (r) => r.values[n] ?? null,
          format: (v) => (typeof v === 'number' ? String(v) : '—'),
          basis: () => undefined,
        }),
      );
    }
    return cols;
  }, [result]);

  const problems = result.diagnostics.filter((d) => d.severity !== 'info');
  const notes = result.diagnostics.filter((d) => d.severity === 'info');
  const taken = target === 'new' && tables.some((x) => x.name === newName);
  const canImport = result.ok && !taken;

  const setColumn = (index: number, value: string) => {
    const columns = [...mapping.columns];
    columns[index] = value === '' ? null : value;
    setMapping({ ...mapping, columns });
  };

  return (
    <section
      className={styles.csv}
      aria-label={t('tables.csv.title', { file: fileName })}
      data-testid="csv-import"
    >
      <h3 className={styles.csvTitle}>{t('tables.csv.title', { file: fileName })}</h3>
      <p className={styles.muted}>{t('tables.csv.intro')}</p>
      <div className={styles.fields}>
        <label className={styles.field} htmlFor={keyColId}>
          {t('tables.csv.keyColumn')}
          <select
            id={keyColId}
            value={mapping.keyColumn}
            onChange={(e) => {
              const keyColumn = Number(e.target.value);
              const columns = [...mapping.columns];
              columns[keyColumn] = null;
              setMapping({ ...mapping, keyColumn, columns });
            }}
          >
            {headers.map((h, i) => (
              <option key={i} value={i}>
                {h || `#${i + 1}`}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field} htmlFor={keyInputId}>
          {t('tables.csv.keyInput')}
          <select
            id={keyInputId}
            value={mapping.keyInput}
            onChange={(e) =>
              setMapping({
                ...mapping,
                keyInput: e.target.value,
                columns: mapping.columns.map((c) => (c === e.target.value ? null : c)),
              })
            }
          >
            {part.inputs.map((i) => (
              <option key={i.name} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field} htmlFor={modeId}>
          {t('tables.mode')}
          <select
            id={modeId}
            value={mapping.mode}
            title={t('tables.modeHint')}
            onChange={(e) => setMapping({ ...mapping, mode: e.target.value as LookupTable['mode'] })}
          >
            <option value="step">{t('tables.mode.step')}</option>
            <option value="exact">{t('tables.mode.exact')}</option>
          </select>
        </label>
      </div>
      <div className={styles.mapping}>
        {headers.map((h, i) =>
          i === mapping.keyColumn ? null : (
            <label key={i} className={styles.field}>
              {t('tables.csv.column', { header: h || `#${i + 1}` })}
              <select value={mapping.columns[i] ?? ''} onChange={(e) => setColumn(i, e.target.value)}>
                <option value="">{t('tables.csv.skip')}</option>
                {part.inputs
                  .filter(
                    (input) =>
                      input.name !== mapping.keyInput &&
                      (mapping.columns[i] === input.name || !mapping.columns.includes(input.name)),
                  )
                  .map((input) => (
                    <option key={input.name} value={input.name}>
                      {input.name}
                    </option>
                  ))}
              </select>
            </label>
          ),
        )}
      </div>
      <fieldset className={styles.target}>
        <legend>{t('tables.csv.target')}</legend>
        {current && (
          <label className={styles.choice}>
            <input
              type="radio"
              name="csv-target"
              checked={target === 'replace'}
              onChange={() => setTarget('replace')}
            />
            {t('tables.csv.targetReplace', { name: current.name })}
          </label>
        )}
        <label className={styles.choice}>
          <input
            type="radio"
            name="csv-target"
            checked={target === 'new'}
            onChange={() => setTarget('new')}
          />
          {t('tables.csv.targetNew')}
        </label>
        {target === 'new' && (
          <div className={styles.field}>
            <label htmlFor={nameId}>{t('tables.csv.newName')}</label>
            <input
              id={nameId}
              type="text"
              value={newName}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={taken ? true : undefined}
              onChange={(e) => setNewName(e.target.value.trim())}
            />
            {taken && <span className={styles.error}>{t('tables.csv.nameTaken', { name: newName })}</span>}
          </div>
        )}
      </fieldset>
      {result.ok && (
        <p role="status" className={styles.muted} data-testid="csv-summary">
          {valueNames(result.table).length > 0
            ? t('tables.csv.summary', {
                rows: result.table.rows.length,
                values: valueNames(result.table).join(', '),
              })
            : t('tables.csv.summaryNone', { rows: result.table.rows.length })}{' '}
          {notes.map((d) => d.message).join(' ')}
        </p>
      )}
      {problems.length > 0 && (
        <div role="alert">
          <p className={styles.problemsTitle}>{t('tables.csv.problems')}</p>
          <ul className={styles.problems}>
            {problems.slice(0, MAX_PROBLEMS).map((d, i) => (
              <li key={i} data-severity={d.severity}>
                {d.message}
              </li>
            ))}
          </ul>
          {problems.length > MAX_PROBLEMS && (
            <p className={styles.muted}>{t('tables.csv.more', { count: problems.length - MAX_PROBLEMS })}</p>
          )}
        </div>
      )}
      {result.ok && (
        <div className={styles.preview}>
          <EditableTable<TableRow>
            label={t('tables.csv.preview')}
            columns={previewColumns}
            rows={result.table.rows}
            getRowId={rowId}
          />
        </div>
      )}
      <div className={styles.actions}>
        <span className={styles.spacer} />
        <button type="button" className={styles.secondary} onClick={onCancel}>
          {t('tables.csv.cancel')}
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={!canImport}
          onClick={() => result.ok && onImport(result.table, target)}
        >
          {t('tables.csv.import')}
        </button>
      </div>
    </section>
  );
}
