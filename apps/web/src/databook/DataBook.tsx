// The data book (M9 step 3, ADR-0124): every built-in table on one screen. A cell is typed in like in a spreadsheet,
// shows the built-in value beside it and can be put back; one switch says whether changes are for this project or for
// all of them. Tables and rules are in `catalog.ts`; nothing here computes a weight.
import type { UnitSystem } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { t, type StringKey } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import dialog from '../package/Dialog.module.css';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useLibraryStore } from '../store/library';
import { useUiStore } from '../store/ui';
import { bookChapters } from './catalog';
import styles from './DataBook.module.css';
import { bookSheets, readBook, type ExcelChoice } from './excel';
import { ExcelReview } from './ExcelReview';
import type { ReadSheet } from '../reports/xlsx/reader';
import { MyParts } from './MyParts';
import { MY_PARTS, partsOf } from './ownParts';
import { gridColumns, showValue } from './gridColumns';
import type { BookData, BookScope } from './layers';
import { changedCells, shareTable, type BookRow, type BookTable, type BookValue } from './table';
import { useDataBook } from './useDataBook';

const same = (a: BookRow['cells'], b: BookRow['cells']) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

/** Rows that did not change keep their identity, so the grid draws only the changed ones. */
function useSteadyRows(rows: BookRow[], tableId: string): BookRow[] {
  const [before, setBefore] = useState<{ tableId: string; source: BookRow[]; rows: BookRow[] }>();
  if (before?.source === rows && before.tableId === tableId) return before.rows;
  const old = before?.tableId === tableId ? new Map(before.rows.map((r) => [r.id, r])) : undefined;
  const out = rows.map((r) => {
    const o = old?.get(r.id);
    return o && o.added === r.added && same(o.cells, r.cells) && same(o.builtin, r.builtin) ? o : r;
  });
  setBefore({ tableId, source: rows, rows: out });
  return out;
}

let drafts = 0;

/** What a search looks at in a row: its names and sizes, not its weights. */
const rowText = (table: BookTable, row: BookRow, units: UnitSystem): string =>
  table.columns
    .filter((c) => c.kind === 'text' || c.key)
    .map((c) => showValue(c, row.cells[c.id] ?? null, units))
    .join(' ')
    .toLowerCase();
const wordsOf = (query: string): string[] => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

export default function DataBook() {
  const close = useUiStore((s) => s.closeDataBook);
  const wanted = useUiStore((s) => s.dataBook?.tableId);
  const book = useDataBook();
  const { data } = book;
  const defaultUnits = useUiStore((s) => s.defaultUnitSystem);
  const doc = useProjectStore(selectDoc);
  const units = doc?.unitSystem ?? defaultUnits;
  const [picked, setPicked] = useState<BookScope>('project');
  const scope: BookScope = book.hasProject ? picked : 'all';
  const [tableId, setTableId] = useState(wanted);
  const [find, setFind] = useState('');
  const titleId = useId();
  const scopeId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
    return () => {
      if (typeof d.close === 'function' && d.open) d.close();
      opener?.focus();
    };
  }, []);

  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState<string>();
  const [incoming, setIncoming] = useState<{ file: string; sheets: readonly ReadSheet[] }>();
  const [taken, setTaken] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const env = data?.env;
  const datasets = env?.datasets;
  const builtinParts = env?.parts?.builtin;
  const chapters = useMemo(
    () => (datasets ? bookChapters({ datasets, parts: { builtin: builtinParts ?? [] } }) : []),
    [datasets, builtinParts],
  );
  const tables = useMemo(() => chapters.flatMap((c) => c.tables), [chapters]);
  const onParts = tableId === MY_PARTS;
  const table = onParts ? undefined : (tables.find((x) => x.id === tableId) ?? tables[0]);
  const kept = useLibraryStore((s) => s.parts);
  const parts = useMemo(() => partsOf(scope, doc, kept), [scope, doc, kept]);
  const counts = useMemo(
    () =>
      new Map(
        data
          ? tables.map((x) => [
              x.id,
              x.company?.state(data, scope) === 'own'
                ? 1
                : x.rows(data, scope).reduce((n, r) => n + changedCells(r).length, 0),
            ])
          : [],
      ),
    [tables, data, scope],
  );

  const needle = find.trim().toLowerCase();
  /** Tables found by their name, and those found only by a row in them. */
  const { listed, byRow } = useMemo(() => {
    const byRow = new Set<string>();
    const words = wordsOf(needle);
    const matches = (chapter: string, x: BookTable) => {
      if (words.length === 0 || `${chapter} ${x.name} ${x.title}`.toLowerCase().includes(needle)) return true;
      const found = data
        ? x.rows(data, scope).some((r) => {
            const text = rowText(x, r, units);
            return words.every((w) => text.includes(w));
          })
        : false;
      if (found) byRow.add(x.id);
      return found;
    };
    const listed = chapters
      .map((c) => ({ ...c, tables: c.tables.filter((x) => matches(t(c.name), x)) }))
      .filter((c) => c.tables.length > 0);
    return { listed, byRow };
  }, [chapters, needle, data, scope, units]);
  const changedAny = [...counts.values()].some((n) => n > 0);

  const saveExcel = async (choice: ExcelChoice) => {
    if (!data) return;
    setSaving(false);
    const [{ writeXlsx }, { downloadBytes }] = await Promise.all([
      import('../reports/xlsx/writer'),
      import('../package/download'),
    ]);
    const name = t('dataBook.excel.file');
    const only = typeof choice === 'object' ? tables.find((x) => x.id === choice.tableId) : undefined;
    downloadBytes(
      writeXlsx(bookSheets(chapters, data, scope, units, choice), { title: name }),
      `${name}${only ? ` - ${only.name.replace(/[\\/:*?"<>|]/g, '-')}` : ''}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  };
  const readExcel = async (file: File) => {
    if (!data) return;
    setFileError(undefined);
    setTaken(false);
    setSaving(false);
    const { readXlsx } = await import('../reports/xlsx/reader');
    const r = readXlsx(new Uint8Array(await file.arrayBuffer()));
    if (!r.ok) return setFileError(t(`dataBook.excel.error.${r.reason}`));
    if (readBook(r.sheets, chapters, data, scope, units, newId, table).found === 0)
      return setFileError(t('dataBook.excel.error.noTable'));
    setIncoming({ file: file.name, sheets: r.sheets });
  };
  // Compared with the data book as it is now, so another choice of "apply to" compares again.
  const review = useMemo(
    () =>
      incoming && data ? readBook(incoming.sheets, chapters, data, scope, units, newId, table) : undefined,
    [incoming, chapters, data, scope, units, table],
  );

  const [rowQuery, setRowQuery] = useState('');
  const show = (id: string) => {
    setIncoming(undefined);
    setTaken(false);
    setTableId(id);
    setRowQuery(byRow.has(id) ? find.trim() : '');
  };

  // Undo here is for the changes this screen makes; the workbench behind it must not undo something else.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    e.stopPropagation();
    book.undo(scope);
  };

  return (
    <dialog
      ref={ref}
      className={styles.book}
      aria-labelledby={titleId}
      data-testid="data-book"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={onKeyDown}
    >
      <header className={styles.header}>
        <div className={styles.titles}>
          <h2 id={titleId} className={styles.title}>
            {t('dataBook.title')}
          </h2>
          <p className={styles.intro}>{t('dataBook.intro')}</p>
        </div>
        <label className={styles.scope} htmlFor={scopeId}>
          {t('dataBook.scope')}
          <select
            id={scopeId}
            value={scope}
            title={book.hasProject ? undefined : t('dataBook.scope.noProject')}
            onChange={(e) => setPicked(e.target.value as BookScope)}
          >
            <option value="project" disabled={!book.hasProject}>
              {t('dataBook.scope.project')}
            </option>
            <option value="all" disabled={!book.canKeep && book.hasProject}>
              {t('dataBook.scope.all')}
            </option>
          </select>
        </label>
        <div className={styles.excel}>
          <button
            type="button"
            className={dialog.secondary}
            aria-expanded={saving}
            disabled={!data}
            onClick={() => setSaving(!saving)}
          >
            {t('dataBook.excel.save')}
          </button>
          <button
            type="button"
            className={dialog.secondary}
            disabled={!data}
            onClick={() => fileRef.current?.click()}
          >
            {t('dataBook.excel.read')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hidden
            data-testid="excel-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void readExcel(f);
            }}
          />
        </div>
        <button type="button" className={dialog.primary} onClick={close}>
          {t('dataBook.close')}
        </button>
      </header>
      {saving && (
        <div className={styles.saveBar} role="group" aria-label={t('dataBook.excel.save')}>
          <span>{t('dataBook.excel.what')}</span>
          {table && (
            <button
              type="button"
              className={dialog.secondary}
              onClick={() => void saveExcel({ tableId: table.id })}
            >
              {t('dataBook.excel.this')}
            </button>
          )}
          <button type="button" className={dialog.secondary} onClick={() => void saveExcel('all')}>
            {t('dataBook.excel.all')}
          </button>
          <button
            type="button"
            className={dialog.secondary}
            disabled={!changedAny}
            title={changedAny ? undefined : t('dataBook.excel.mineNone')}
            onClick={() => void saveExcel('mine')}
          >
            {t('dataBook.excel.mine')}
          </button>
          <span>{t('dataBook.excel.noPrices')}</span>
        </div>
      )}
      {fileError && (
        <p role="alert" className={styles.alert}>
          {fileError}
        </p>
      )}
      {!book.canKeep && scope === 'all' && (
        <p role="alert" className={styles.alert}>
          {t('dataBook.unavailable')}
        </p>
      )}
      {book.error && (
        <p role="alert" className={styles.alert}>
          {t('dataBook.failed', { reason: book.error })}
        </p>
      )}
      {taken && (
        <p className={styles.notice} role="status">
          {t('dataBook.excel.done')}
          {book.canUndo(scope) && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                book.undo(scope);
                setTaken(false);
              }}
            >
              {t('dataBook.undo')}
            </button>
          )}
        </p>
      )}
      <div className={styles.body}>
        <nav className={styles.nav} aria-label={t('dataBook.tables')}>
          <input
            type="search"
            className={styles.find}
            aria-label={t('dataBook.search')}
            placeholder={t('dataBook.search')}
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
          <div className={styles.chapters}>
            {listed.map((c) => {
              const current = c.tables.some((x) => x.id === table?.id);
              const open = needle !== '' || current;
              const n = c.tables.reduce((sum, x) => sum + (counts.get(x.id) ?? 0), 0);
              return (
                <section key={c.id} className={styles.chapter}>
                  <button
                    type="button"
                    className={styles.chapterName}
                    aria-expanded={open}
                    data-current={current || undefined}
                    onClick={() => show(c.tables[0]!.id)}
                  >
                    {t(c.name)}
                    {n > 0 && !open && <Mark n={n} />}
                  </button>
                  {open && (
                    <ul>
                      {c.tables.map((x) => (
                        <li key={x.id}>
                          <button
                            type="button"
                            className={styles.tableName}
                            aria-current={x.id === table?.id || undefined}
                            onClick={() => show(x.id)}
                          >
                            {x.name}
                            {(counts.get(x.id) ?? 0) > 0 && <Mark n={counts.get(x.id)!} />}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {(needle === '' ||
              [t('dataBook.parts.title'), ...parts.map((p) => p.name)].some((x) =>
                x.toLowerCase().includes(needle),
              )) && (
              <section className={styles.chapter}>
                <button
                  type="button"
                  className={styles.chapterName}
                  aria-current={onParts || undefined}
                  data-current={onParts || undefined}
                  onClick={() => show(MY_PARTS)}
                >
                  {t('dataBook.parts.title')}
                  {parts.length > 0 && <Mark n={parts.length} label="dataBook.parts.count" />}
                </button>
              </section>
            )}
          </div>
        </nav>
        {data && incoming && review ? (
          <ExcelReview
            file={incoming.file}
            review={review}
            scope={scope}
            onUse={() => {
              book.apply(review.next);
              setIncoming(undefined);
              setTaken(true);
            }}
            onCancel={() => setIncoming(undefined)}
          />
        ) : onParts ? (
          <MyParts key={scope} scope={scope} />
        ) : data && table ? (
          <TableView
            key={`${table.id}:${scope}:${rowQuery}`}
            find={rowQuery}
            table={table}
            data={data}
            scope={scope}
            units={units}
            apply={book.apply}
            undo={book.canUndo(scope) ? () => book.undo(scope) : undefined}
          />
        ) : (
          <p className={styles.waiting}>{t('dataBook.loading')}</p>
        )}
      </div>
    </dialog>
  );
}

function Mark({ n, label = 'dataBook.changedMark' }: { n: number; label?: StringKey }) {
  return (
    <span className={styles.mark} title={t(label, { count: n })}>
      <span aria-hidden="true">{n}</span>
      <span className="visually-hidden">{t(label, { count: n })}</span>
    </span>
  );
}

interface TableViewProps {
  table: BookTable;
  data: BookData;
  scope: BookScope;
  units: UnitSystem;
  /** Search text the table opens with. */
  find: string;
  apply: (next: BookData) => void;
  undo: (() => void) | undefined;
}

function TableView({ table, data, scope, units, find, apply, undo }: TableViewProps) {
  const [query, setQuery] = useState(find);
  const [onlyMine, setOnlyMine] = useState(false);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<{ text: string; undo?: boolean; error?: boolean } | null>(null);
  const [own, setOwn] = useState<readonly BookRow[]>([]);
  const [draftProblems, setDraftProblems] = useState<
    Readonly<Record<string, { column?: string; message: string }>>
  >({});

  const kept = useSteadyRows(
    useMemo(() => table.rows(data, scope), [table, data, scope]),
    table.id,
  );
  const state = table.company?.state(data, scope);
  const standard = table.company?.standard(data, scope);
  const canAdd = table.add !== undefined && (table.canAdd?.(data, scope) ?? true);
  const changed = kept.reduce((n, r) => n + changedCells(r).length, 0);
  const shared = useMemo(() => {
    if (scope === 'all') return 0;
    const all = new Map(table.rows(data, 'all').map((r) => [r.id, r]));
    return kept.reduce(
      (n, r) => n + changedCells(r).filter((c) => all.get(r.id)?.cells[c] === r.cells[c]).length,
      0,
    );
  }, [table, data, scope, kept]);
  const mine = state === 'own' || changed > shared;

  const words = wordsOf(query);
  const rows = [
    ...kept.filter((r) => {
      if (onlyMine && changedCells(r).length === 0) return false;
      if (words.length === 0) return true;
      const text = rowText(table, r, units);
      return words.every((w) => text.includes(w));
    }),
    ...own,
  ];

  const columns = useMemo(
    () =>
      gridColumns(table, scope, units, (row, column) => {
        if (!row.draft) return undefined;
        const c = table.columns.find((x) => x.id === column)!;
        if ((c.key || c.required) && !c.optional && (row.cells[column] ?? null) === null)
          return t('dataBook.error.fill', { column: c.header });
        const p = draftProblems[row.id];
        return p?.column === column ? p.message : undefined;
      }),
    [table, scope, units, draftProblems],
  );

  const onChange = (next: BookRow[], change: TableChange) => {
    setNotice(null);
    if (change.type === 'insert') {
      const added = next.find((r) => r.id === change.rowId)!;
      setOwn([...own, added]);
      return;
    }
    if (change.type === 'delete') {
      const row = rows.find((r) => r.id === change.rowId);
      if (!row) return;
      if (row.draft) setOwn(own.filter((r) => r !== row));
      else if (row.added && table.remove) {
        apply(table.remove(data, scope, row));
        setNotice({ text: t('dataBook.done.deleted'), undo: true });
      } else {
        let out = data;
        for (const c of changedCells(row)) {
          const r = table.set(out, scope, row, c, null, newId);
          if (r.ok) out = r.data;
        }
        apply(out);
      }
      return;
    }
    // Typed or pasted: every row that changed.
    const before = new Map(rows.map((r) => [r.id, r]));
    const waiting = new Map(own.map((r) => [r.id, r]));
    const problems: Record<string, { column?: string; message: string }> = {};
    let out = data;
    let refused: string | undefined;
    for (const row of next) {
      const old = before.get(row.id);
      if (old === row) continue;
      if (row.draft) {
        const r = table.add!(out, scope, row.cells, newId);
        if (r.ok) {
          out = r.data;
          waiting.delete(row.id);
        } else {
          waiting.set(row.id, row);
          problems[row.id] = r;
        }
        continue;
      }
      if (!old) continue;
      for (const c of Object.keys(row.cells)) {
        const v: BookValue = row.cells[c] ?? null;
        if (v === (old.cells[c] ?? null)) continue;
        const r = table.set(out, scope, old, c, v, newId);
        if (r.ok) out = r.data;
        else refused = r.message;
      }
    }
    setOwn([...waiting.values()]);
    setDraftProblems({ ...draftProblems, ...problems });
    if (refused) setNotice({ text: refused, error: true });
    if (out !== data) apply(out);
  };

  const act = (next: BookData, text: string) => {
    apply(next);
    setAsking(false);
    setNotice({ text, undo: true });
  };

  const summary =
    state === 'own'
      ? undefined
      : [
          changed === 0
            ? t('dataBook.none')
            : t(changed === 1 ? 'dataBook.count.one' : 'dataBook.count.other', { count: changed }),
          ...(shared > 0
            ? [
                table.starting
                  ? t('dataBook.shared.new', { count: shared })
                  : t(shared === 1 ? 'dataBook.shared.one' : 'dataBook.shared.other', { count: shared }),
              ]
            : []),
        ].join(' ');

  return (
    <section className={styles.view} aria-label={table.title} data-testid="data-book-table">
      <div className={styles.top}>
        <div className={styles.about}>
          <h3 className={styles.tableTitle}>{table.title}</h3>
          <p className={styles.source}>{table.source}</p>
        </div>
        <div className={styles.tools}>
          <input
            type="search"
            className={styles.find}
            aria-label={t('dataBook.searchRows')}
            placeholder={t('dataBook.searchRows')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className={styles.check}>
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
            {t('dataBook.onlyMine')}
          </label>
        </div>
      </div>

      <div className={styles.bar} data-tone={state === 'own' || changed > 0 ? 'mine' : undefined}>
        <span className={styles.barText} role="status">
          {[
            state === 'general' && standard
              ? t('dataBook.company.standard', { name: standard })
              : state && t(`dataBook.company.${state}`),
            state === 'general' && changed === 0 ? undefined : summary,
            table.starting && scope === 'all' ? t('dataBook.starting') : undefined,
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
        <span className={styles.barActions}>
          {asking ? (
            <>
              <span>{t(state === 'own' ? 'dataBook.company.ask' : 'dataBook.putAllBack.ask')}</span>
              <button
                type="button"
                className={dialog.primary}
                onClick={() => act(table.reset(data, scope), t('dataBook.done.back'))}
              >
                {t(state === 'own' ? 'dataBook.company.yes' : 'dataBook.yes')}
              </button>
              <button type="button" className={dialog.secondary} onClick={() => setAsking(false)}>
                {t('dataBook.no')}
              </button>
            </>
          ) : (
            <>
              {table.company && state !== 'own' && (
                <>
                  <button
                    type="button"
                    className={dialog.secondary}
                    onClick={() => apply(table.company!.start(data, scope, 'copy', newId))}
                  >
                    {t('dataBook.company.copy')}
                  </button>
                  <button
                    type="button"
                    className={dialog.secondary}
                    onClick={() => apply(table.company!.start(data, scope, 'blank', newId))}
                  >
                    {t('dataBook.company.blank')}
                  </button>
                </>
              )}
              {scope === 'project' && mine && (
                <button
                  type="button"
                  className={dialog.secondary}
                  onClick={() =>
                    act(
                      shareTable(table, data, newId),
                      t(table.starting ? 'dataBook.done.new' : 'dataBook.done.shared'),
                    )
                  }
                >
                  {t(table.starting ? 'dataBook.useNew' : 'dataBook.useAll')}
                </button>
              )}
              {mine && (
                <button type="button" className={dialog.secondary} onClick={() => setAsking(true)}>
                  {t(
                    state !== 'own'
                      ? 'dataBook.putAllBack'
                      : scope === 'project' &&
                          table.company!.state({ ...data, project: null }, 'project') === 'all'
                        ? 'dataBook.company.backAll'
                        : 'dataBook.company.back',
                  )}
                </button>
              )}
            </>
          )}
        </span>
      </div>

      {(notice || own.length > 0) && (
        <p className={styles.notice} role="status" data-error={notice?.error || undefined}>
          {notice?.text ?? t('dataBook.draft')}
          {notice?.undo && undo && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                undo();
                setNotice(null);
              }}
            >
              {t('dataBook.undo')}
            </button>
          )}
        </p>
      )}

      <div className={styles.grid}>
        <EditableTable<BookRow>
          label={table.title}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.id}
          onChange={onChange}
          emptyHint={t('dataBook.noMatch')}
          rowAction={(r) =>
            r.draft || (r.added === scope && table.remove)
              ? 'delete'
              : !r.added && changedCells(r).length > 0
                ? 'reset'
                : undefined
          }
          {...(canAdd && {
            createRow: (): BookRow => ({
              id: `draft-${++drafts}`,
              cells: Object.fromEntries(table.columns.filter((c) => !c.of).map((c) => [c.id, null])),
              builtin: {},
              draft: true,
            }),
          })}
        />
      </div>
    </section>
  );
}
