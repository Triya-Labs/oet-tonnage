// Lookup-table editor (PRD §12.3, M4 item 3, ADR-0051): the tables of one part, each a key input, a match
// mode, the inputs it drives and its rows in the shared EditableTable (Excel paste, keyboard-complete).
// Controlled: the caller owns the part and its undo history (the tables dialog, the part editor).
// CSV import goes through the kernel's `lookupTableFromCsv` (KERNEL §15.7), the same parser packs use.
import {
  lookupTableRow,
  lookupTableToCsv,
  parseCsvNumber,
  type LookupTable,
  type Part,
} from '@oet/tonnage-core';
import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type Column, type TableChange } from '../components/table';
import { downloadBytes } from '../package/download';
import { CsvImportPanel } from './CsvImportPanel';
import {
  addValueColumn,
  isSorted,
  keepRowId,
  newRow,
  newTable,
  removeValueColumn,
  rowId,
  setRowValue,
  sortRows,
  tableProblems,
  valueNames,
  type InputDef,
  type TableProblems,
  type TableRow,
} from './model';
import styles from './LookupTablesEditor.module.css';

const UNIT_LABEL: Record<InputDef['unit'], string | undefined> = {
  mm: 'mm',
  kg: 'kg',
  deg: '°',
  count: undefined,
  none: undefined,
};

function parseNumber(text: string, required: boolean) {
  if (text.trim() === '') {
    return required
      ? ({ ok: false, message: t('tables.error.key') } as const)
      : ({ ok: true, value: null } as const);
  }
  const n = parseCsvNumber(text, '\t');
  return n === undefined
    ? ({ ok: false, message: t(required ? 'tables.error.key' : 'tables.error.number') } as const)
    : ({ ok: true, value: n } as const);
}

const formatNumber = (v: unknown) => (typeof v === 'number' ? String(v) : '—');

function gridColumns(table: LookupTable, inputs: readonly InputDef[]): Column<TableRow>[] {
  const unitOf = (name: string) => inputs.find((i) => i.name === name)?.unit;
  const key: Column<TableRow> = {
    id: 'key',
    header: table.keyInput,
    ...(UNIT_LABEL[unitOf(table.keyInput) ?? 'none'] ? { unit: UNIT_LABEL[unitOf(table.keyInput)!]! } : {}),
    kind: 'number',
    description: t('tables.col.keyHint', { name: table.keyInput }),
    width: 130,
    aliases: ['key'],
    get: (r) => r.key,
    set: (r, v) => keepRowId(r, { ...r, key: typeof v === 'number' ? v : r.key }),
    format: formatNumber,
    parse: (text) => parseNumber(text, true),
    validate: (v, row, rows) =>
      rows.some((o) => o !== row && o.key === v)
        ? t('tables.error.duplicateKey', { key: String(v) })
        : undefined,
  };
  const values = valueNames(table).map<Column<TableRow>>((name) => {
    const unit = UNIT_LABEL[unitOf(name) ?? 'none'];
    return {
      id: `v:${name}`,
      header: name,
      ...(unit ? { unit } : {}),
      kind: 'number',
      description: t('tables.col.valueHint', { name }),
      width: 120,
      get: (r) => r.values[name] ?? null,
      set: (r, v) => setRowValue(r, name, typeof v === 'number' ? v : null),
      format: formatNumber,
      parse: (text) => parseNumber(text, false),
    };
  });
  return [key, ...values];
}

export interface LookupTablesEditorProps {
  /** The part being edited; its `tables` are the ones shown. */
  part: Part;
  /** One call per user action; `key` coalesces typing into one undo step. */
  onChange: (tables: LookupTable[], key?: string) => void;
}

export function LookupTablesEditor({ part, onChange }: LookupTablesEditorProps) {
  const tables = useMemo(() => part.tables ?? [], [part.tables]);
  const [active, setActive] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [csv, setCsv] = useState<{ fileName: string; text: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const index = Math.min(active, Math.max(0, tables.length - 1));
  const table = tables[index];
  const problems = useMemo(() => tableProblems(part, tables), [part, tables]);

  const replace = (next: LookupTable, key?: string) =>
    onChange(
      tables.map((x, i) => (i === index ? next : x)),
      key,
    );

  const addTable = () => {
    const created = newTable(part, tables);
    onChange([...tables, created]);
    setActive(tables.length);
    setConfirmDelete(false);
    setCsv(null);
  };

  const deleteTable = () => {
    onChange(tables.filter((_, i) => i !== index));
    setActive(Math.max(0, index - 1));
    setConfirmDelete(false);
  };

  const exportCsv = () => {
    if (!table) return;
    downloadBytes(
      new TextEncoder().encode(lookupTableToCsv(table)),
      `${part.id}.${table.name}.csv`,
      'text/csv',
    );
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setCsv({ fileName: file.name, text: await file.text() });
      setNotice(null);
    } catch (err) {
      setNotice({
        tone: 'error',
        text: t('tables.csv.readFailed', { reason: err instanceof Error ? err.message : String(err) }),
      });
    }
  };

  const onImported = (imported: LookupTable, target: 'replace' | 'new') => {
    if (target === 'new' || !table) {
      onChange([...tables, imported]);
      setActive(tables.length);
    } else {
      replace({ ...table, keyInput: imported.keyInput, mode: imported.mode, rows: imported.rows });
    }
    setCsv(null);
    setNotice({
      tone: 'ok',
      text: t('tables.csv.imported', { rows: imported.rows.length, name: imported.name }),
    });
  };

  return (
    <div className={styles.editor} data-testid="lookup-tables-editor">
      <nav className={styles.list} aria-label={t('tables.list')}>
        {tables.length === 0 && <p className={styles.muted}>{t('tables.none')}</p>}
        <ul>
          {tables.map((x, i) => (
            <li key={`${i}:${x.name}`}>
              <button
                type="button"
                className={styles.tableButton}
                aria-current={i === index ? 'true' : undefined}
                data-problem={problemCount(problems[i]) > 0 ? 'true' : undefined}
                onClick={() => {
                  setActive(i);
                  setConfirmDelete(false);
                  setCsv(null);
                }}
              >
                <span className={styles.tableName}>{x.name || '—'}</span>
                <span className={styles.tableMeta}>
                  {x.keyInput} → {valueNames(x).join(', ') || t('tables.drivesNone')}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className={styles.secondary}
          onClick={addTable}
          disabled={part.inputs.length === 0}
          title={part.inputs.length === 0 ? t('tables.noInputs') : undefined}
        >
          {t('tables.new')}
        </button>
        <button
          type="button"
          className={styles.secondary}
          disabled={part.inputs.length === 0}
          onClick={() => fileInput.current?.click()}
        >
          {t('tables.importCsv')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          hidden
          aria-label={t('tables.importCsv')}
          data-testid="tables-csv-input"
          onChange={(e) => void onFile(e)}
        />
      </nav>
      <div className={styles.detail}>
        {notice && (
          <p role={notice.tone === 'error' ? 'alert' : 'status'} className={styles[notice.tone]}>
            {notice.text}
          </p>
        )}
        {csv ? (
          <CsvImportPanel
            key={csv.fileName + csv.text.length}
            fileName={csv.fileName}
            text={csv.text}
            part={part}
            current={table}
            onCancel={() => setCsv(null)}
            onImport={onImported}
          />
        ) : table ? (
          <TableDetail
            key={index}
            part={part}
            table={table}
            problems={problems[index]!}
            onChange={replace}
            confirmDelete={confirmDelete}
            setConfirmDelete={setConfirmDelete}
            onDelete={deleteTable}
            onExport={exportCsv}
          />
        ) : null}
      </div>
    </div>
  );
}

const problemCount = (p: TableProblems | undefined) =>
  p ? (p.name ? 1 : 0) + (p.keyInput ? 1 : 0) + Object.keys(p.columns).length + p.table.length : 0;

function TableDetail({
  part,
  table,
  problems,
  onChange,
  confirmDelete,
  setConfirmDelete,
  onDelete,
  onExport,
}: {
  part: Part;
  table: LookupTable;
  problems: TableProblems;
  onChange: (table: LookupTable, key?: string) => void;
  confirmDelete: boolean;
  setConfirmDelete: (v: boolean) => void;
  onDelete: () => void;
  onExport: () => void;
}) {
  const nameId = useId();
  const keyId = useId();
  const modeId = useId();
  const addId = useId();
  const tryId = useId();
  const [tryKey, setTryKey] = useState('');
  const names = valueNames(table);
  const columns = useMemo(() => gridColumns(table, part.inputs), [table, part.inputs]);
  const addable = part.inputs.filter((i) => i.name !== table.keyInput && !names.includes(i.name));

  const onRows = (rows: TableRow[], change: TableChange) =>
    onChange(
      { ...table, rows },
      change.type === 'edit' ? `table:${table.name}:${change.rowId}:${change.columnId}` : undefined,
    );

  const tried = useMemo(() => {
    const k = parseCsvNumber(tryKey, '\t');
    if (k === undefined || table.rows.length === 0) return undefined;
    const r = lookupTableRow(sortRows(table), k);
    if (!r.ok) return t('tables.tryNone');
    const values =
      Object.entries(r.row.values)
        .map(([n, v]) => `${n} = ${v}`)
        .join(', ') || t('tables.tryNoValues');
    return t(r.belowRange ? 'tables.tryBelow' : 'tables.tryRow', { key: r.row.key, values });
  }, [tryKey, table]);

  return (
    <section className={styles.detailBody} aria-label={table.name}>
      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor={nameId}>{t('tables.name')}</label>
          <input
            id={nameId}
            type="text"
            value={table.name}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={problems.name ? true : undefined}
            onChange={(e) => onChange({ ...table, name: e.target.value.trim() }, 'table:name')}
          />
          {problems.name && <span className={styles.error}>{problems.name}</span>}
        </div>
        <div className={styles.field}>
          <label htmlFor={keyId}>{t('tables.keyInput')}</label>
          <select
            id={keyId}
            value={table.keyInput}
            title={t('tables.keyInputHint')}
            aria-invalid={problems.keyInput ? true : undefined}
            onChange={(e) =>
              onChange(removeValueColumn({ ...table, keyInput: e.target.value }, e.target.value))
            }
          >
            {!part.inputs.some((i) => i.name === table.keyInput) && (
              <option value={table.keyInput}>{table.keyInput}</option>
            )}
            {part.inputs.map((i) => (
              <option key={i.name} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
          {problems.keyInput && <span className={styles.error}>{problems.keyInput}</span>}
        </div>
        <label className={styles.field} htmlFor={modeId}>
          {t('tables.mode')}
          <select
            id={modeId}
            value={table.mode}
            title={t('tables.modeHint')}
            onChange={(e) => onChange({ ...table, mode: e.target.value as LookupTable['mode'] })}
          >
            <option value="step">{t('tables.mode.step')}</option>
            <option value="exact">{t('tables.mode.exact')}</option>
          </select>
        </label>
      </div>
      <div className={styles.drives}>
        <span className={styles.drivesLabel} title={t('tables.drivesHint')}>
          {t('tables.drives')}
        </span>
        {names.length === 0 && <span className={styles.muted}>{t('tables.drivesNone')}</span>}
        <ul className={styles.chips}>
          {names.map((n) => (
            <li key={n} className={styles.chip} data-problem={problems.columns[n] ? 'true' : undefined}>
              <span title={problems.columns[n]}>{n}</span>
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={t('tables.removeColumn', { name: n })}
                onClick={() => onChange(removeValueColumn(table, n))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {addable.length > 0 && (
          <select
            id={addId}
            className={styles.addSelect}
            aria-label={t('tables.addColumnLabel')}
            value=""
            onChange={(e) => {
              const input = part.inputs.find((i) => i.name === e.target.value);
              if (input) onChange(addValueColumn(table, input.name, input.default));
            }}
          >
            <option value="">{t('tables.addColumn')}</option>
            {addable.map((i) => (
              <option key={i.name} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {Object.entries(problems.columns).map(([n, m]) => (
        <p key={n} role="alert" className={styles.error}>
          {n}: {m}
        </p>
      ))}
      {problems.table.map((m) => (
        <p key={m} role="alert" className={styles.error}>
          {m}
        </p>
      ))}
      <div className={styles.grid}>
        <EditableTable<TableRow>
          label={t('tables.grid', { name: table.name })}
          columns={columns}
          rows={table.rows}
          getRowId={rowId}
          onChange={onRows}
          createRow={() => newRow(table)}
          duplicateRow={(r) => ({ key: newRow(table).key, values: { ...r.values } })}
          emptyHint={t('tables.empty')}
        />
      </div>
      {!isSorted(table) && (
        <p className={styles.warning}>
          {t('tables.unsorted')}{' '}
          <button type="button" className={styles.link} onClick={() => onChange(sortRows(table))}>
            {t('tables.sort')}
          </button>
        </p>
      )}
      <div className={styles.actions}>
        <label className={styles.tryField} htmlFor={tryId} title={t('tables.tryHint')}>
          {t('tables.try')}
          <input
            id={tryId}
            type="text"
            inputMode="decimal"
            value={tryKey}
            placeholder={table.keyInput}
            onChange={(e) => setTryKey(e.target.value)}
          />
        </label>
        <output htmlFor={tryId} className={styles.tryResult} data-testid="tables-try-result">
          {tried}
        </output>
        <span className={styles.spacer} />
        <button type="button" className={styles.secondary} onClick={onExport}>
          {t('tables.exportCsv')}
        </button>
        {confirmDelete ? (
          <>
            <button type="button" className={styles.dangerButton} onClick={onDelete}>
              {t('tables.deleteConfirm', { name: table.name })}
            </button>
            <button type="button" className={styles.secondary} onClick={() => setConfirmDelete(false)}>
              {t('tables.cancel')}
            </button>
          </>
        ) : (
          <button type="button" className={styles.secondary} onClick={() => setConfirmDelete(true)}>
            {t('tables.delete')}
          </button>
        )}
      </div>
    </section>
  );
}
