// Library dialog (PRD §12.4, M4 item 2, ADR-0049): every part, material spec and dataset override across the three
// scopes, built-in (read-only), the user's library (this browser, every project) and the open project's own
// copies, with promote (project → library), remove from library (which resets a replaced built-in), and export /
// import of the library file. The only editable cell is the row's Select tick; the actions work on the ticks.
import { bodyBindings, type Part } from '@oet/tonnage-core';
import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { t, type StringKey } from '../app/i18n';
import {
  EditableTable,
  checkboxColumn,
  computedColumn,
  type Column,
  type TableChange,
} from '../components/table';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { builtinSpecs } from './available';
import { useEvaluationStore } from '../store/evaluation';
import { library, useLibraryStore } from '../store/library';
import { usePartEditorStore } from '../parts/editorStore';
import { selectDoc, selectEquipment, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { PartTablesDialog, type PartLayer } from '../tables/PartTablesDialog';
import { downloadLibrary, importLibraryText } from './file';
import {
  canPromote,
  canRemove,
  filterRows,
  projectItems,
  scopeRows,
  type LibraryContents,
  type LibraryItemKind,
  type ScopeFilter,
  type ScopeName,
  type ScopeRow,
} from './model';
import styles from './LibraryDialog.module.css';

interface Row extends ScopeRow {
  selected: boolean;
}

const KIND_KEY: Record<LibraryItemKind, StringKey> = {
  part: 'library.kind.part',
  spec: 'library.kind.spec',
  override: 'library.kind.override',
  sizes: 'library.kind.sizes',
  starting: 'library.kind.starting',
};
const SCOPE_KEY: Record<ScopeName, StringKey> = {
  builtin: 'library.scope.builtin',
  library: 'library.scope.library',
  project: 'library.scope.project',
};
const statusText = (r: ScopeRow) => t(`library.status.${r.status}` as StringKey);
const statusHint = (r: ScopeRow) => t(`library.status.${r.status}Hint` as StringKey);

function columns(): Column<Row>[] {
  const text = (id: string, header: StringKey, width: number, get: (r: Row) => string) => ({
    ...computedColumn<Row>({ id, header: t(header), width, get, basis: () => undefined }),
    align: 'start' as const,
  });
  return [
    checkboxColumn<Row>({
      id: 'selected',
      header: t('library.col.select'),
      description: t('library.col.selectHint'),
      width: 64,
      field: 'selected',
    }),
    text('scope', 'library.col.scope', 88, (r) => t(SCOPE_KEY[r.scope])),
    text('kind', 'library.col.kind', 120, (r) => t(KIND_KEY[r.kind])),
    text('id', 'library.col.id', 200, (r) => r.id),
    text('version', 'library.col.version', 120, (r) => r.version),
    text('name', 'library.col.name', 200, (r) => r.name),
    text('detail', 'library.col.detail', 150, (r) => r.detail),
    {
      ...computedColumn<Row>({
        id: 'status',
        header: t('library.col.status'),
        width: 170,
        get: (r) => statusText(r),
        basis: (r) => statusHint(r),
      }),
      align: 'start',
    },
  ];
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

export function LibraryDialog() {
  const setLibraryOpen = useUiStore((s) => s.setLibraryOpen);
  const setPacksOpen = useUiStore((s) => s.setPacksOpen);
  const close = () => setLibraryOpen(false);
  const env = useEvaluationStore((s) => s.env);
  const doc = useProjectStore(selectDoc);
  const lib = useLibraryStore();
  const [filter, setFilter] = useState<ScopeFilter>({ scope: 'all', kind: 'all', query: '' });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [tablesOf, setTablesOf] = useState<{ part: Part; layer: PartLayer } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const scopeId = useId();
  const kindId = useId();
  const searchId = useId();

  const project: LibraryContents | null = useMemo(
    () =>
      doc
        ? {
            parts: doc.scoped.parts,
            specs: doc.scoped.specs,
            overrides: doc.scoped.datasetOverrides,
            sizes: [],
          }
        : null,
    [doc],
  );
  const builtin = useMemo(
    () => ({
      parts: env?.parts?.builtin ?? [],
      specs: builtinSpecs(env),
    }),
    [env],
  );
  const all = useMemo(
    () =>
      scopeRows({
        builtin,
        library: { parts: lib.parts, specs: lib.specs, overrides: lib.overrides, sizes: lib.sizes },
        project,
      }),
    [builtin, lib.parts, lib.specs, lib.overrides, lib.sizes, project],
  );
  const shown = useMemo(() => filterRows(all, filter), [all, filter]);
  const rows = useMemo<Row[]>(
    () => shown.map((r) => ({ ...r, selected: selected.has(r.rowId) })),
    [shown, selected],
  );
  const cols = useMemo(() => columns(), []);

  const picked = all.filter((r) => selected.has(r.rowId));
  // Part authoring (ADR-0050): New part, or Edit the one ticked part (a built-in is saved as the user's copy).
  const openPartEditor = usePartEditorStore((s) => s.open);
  const equipment = useProjectStore(selectEquipment);
  const partSources: Record<ScopeName, readonly Part[]> = {
    builtin: builtin.parts,
    library: lib.parts,
    project: doc?.scoped.parts ?? [],
  };
  const pickedPart = picked.length === 1 && picked[0]!.kind === 'part' ? picked[0]! : undefined;
  const editablePart = pickedPart
    ? partSources[pickedPart.scope].find((p) => p.id === pickedPart.id && p.version === pickedPart.version)
    : undefined;
  const editorOptions = () => ({
    takenIds: [...builtin.parts, ...lib.parts, ...(doc?.scoped.parts ?? [])].map((p) => p.id),
    ...(equipment ? { bindings: bodyBindings(equipment.body) } : {}),
  });
  const toPromote = picked.filter(canPromote);
  const replacing = toPromote.filter((r) => r.status === 'differs').length;
  const toRemove = picked.filter(canRemove);
  const ready = lib.status === 'ready' && !busy;

  const onChange = (next: Row[], change: TableChange) => {
    // Only the Select tick is editable; "Reset" on a fixed row clears its tick.
    const s = new Set(selected);
    if (change.type === 'delete') s.delete(change.rowId);
    else
      for (const r of next) {
        if (r.selected) s.add(r.rowId);
        else s.delete(r.rowId);
      }
    setSelected(s);
    setConfirmRemove(false);
  };

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ tone: 'ok', text: await job() });
      setSelected(new Set());
    } catch (e) {
      setNotice({
        tone: 'error',
        text: t('library.failed', { reason: e instanceof Error ? e.message : String(e) }),
      });
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  const promote = () =>
    run(async () => {
      const r = await library()!.merge(projectItems(toPromote, project!));
      return t('library.promoted', { added: r.added, replaced: r.replaced, unchanged: r.unchanged });
    });
  const remove = () =>
    run(async () => {
      await library()!.remove(toRemove.map((r) => ({ kind: r.kind, identity: r.identity })));
      return t('library.removed', { count: toRemove.length });
    });

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setNotice(null);
    const out = await importLibraryText(await file.text());
    setBusy(false);
    if (!out.ok) {
      setNotice({ tone: 'error', text: t('library.importFailed', { reason: out.message }) });
      return;
    }
    const done = t('library.imported', {
      added: out.report.added,
      replaced: out.report.replaced,
      unchanged: out.report.unchanged,
    });
    const skipped = out.problems.length
      ? ` ${t('library.importSkipped', { count: out.problems.length, list: out.problems.slice(0, 3).join('; ') })}`
      : '';
    setNotice({ tone: out.problems.length ? 'error' : 'ok', text: done + skipped });
  };

  return (
    <>
      <Dialog
        title={t('library.title')}
        onClose={close}
        testId="library-dialog"
        size="wide"
        footer={
          <>
            <span className={dialog.footerNote} data-testid="library-counts">
              {t('library.counts', {
                parts: lib.parts.length,
                specs: lib.specs.length,
                overrides: lib.overrides.length,
              })}
            </span>
            <button type="button" className={styles.secondary} onClick={() => setPacksOpen(true)}>
              {t('packs.open')}
            </button>
            <button type="button" className={styles.secondary} onClick={() => downloadLibrary()}>
              {t('library.export')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={!ready}
              onClick={() => fileInput.current?.click()}
            >
              {t('library.import')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              aria-label={t('library.import')}
              data-testid="library-import-input"
              onChange={(e) => void onFile(e)}
            />
            <button type="button" className={styles.primary} onClick={close}>
              {t('library.close')}
            </button>
          </>
        }
      >
        <p className={dialog.hint}>{t('library.intro')}</p>
        {lib.status === 'loading' && <p className={dialog.hint}>{t('library.loading')}</p>}
        {lib.status === 'unavailable' && (
          <p role="alert" className={styles.error}>
            {t('library.unavailable', { reason: lib.error ?? '' })}
          </p>
        )}
        {lib.problems.length > 0 && (
          <p role="alert" className={styles.error}>
            {t('library.problems', { count: lib.problems.length, list: lib.problems.slice(0, 3).join('; ') })}
          </p>
        )}
        <div className={styles.filters}>
          <label className={dialog.field} htmlFor={scopeId}>
            {t('library.filterScope')}
            <select
              id={scopeId}
              className={styles.select}
              value={filter.scope}
              onChange={(e) => setFilter({ ...filter, scope: e.target.value as ScopeFilter['scope'] })}
            >
              <option value="all">{t('library.scope.all')}</option>
              {(['builtin', 'library', 'project'] as const).map((s) => (
                <option key={s} value={s}>
                  {t(SCOPE_KEY[s])}
                </option>
              ))}
            </select>
          </label>
          <label className={dialog.field} htmlFor={kindId}>
            {t('library.filterKind')}
            <select
              id={kindId}
              className={styles.select}
              value={filter.kind}
              onChange={(e) => setFilter({ ...filter, kind: e.target.value as ScopeFilter['kind'] })}
            >
              <option value="all">{t('library.kind.all')}</option>
              <option value="part">{t('library.kind.parts')}</option>
              <option value="spec">{t('library.kind.specs')}</option>
              <option value="override">{t('library.kind.overrides')}</option>
            </select>
          </label>
          <label className={`${dialog.field} ${styles.search}`} htmlFor={searchId}>
            {t('library.search')}
            <input
              id={searchId}
              type="search"
              value={filter.query}
              placeholder={t('library.searchPlaceholder')}
              onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            />
          </label>
        </div>
        <div className={styles.table}>
          <EditableTable<Row>
            label={t('library.table')}
            columns={cols}
            rows={rows}
            getRowId={(r) => r.rowId}
            onChange={onChange}
            fixedRows
            emptyHint={t('library.empty')}
          />
        </div>
        <div className={styles.actions}>
          <span className={styles.count} role="status">
            {t('library.selected', { count: picked.length })}
          </span>
          <button
            type="button"
            className={styles.secondary}
            disabled={rows.length === 0}
            onClick={() => setSelected(new Set([...selected, ...shown.map((r) => r.rowId)]))}
          >
            {t('library.selectShown')}
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={selected.size === 0}
            onClick={() => {
              setSelected(new Set());
              setConfirmRemove(false);
            }}
          >
            {t('library.clearSelection')}
          </button>
          <button type="button" className={styles.secondary} onClick={() => openPartEditor(editorOptions())}>
            {t('parts.editor.open')}
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={!editablePart}
            title={t('parts.editor.editDescription')}
            onClick={() =>
              editablePart &&
              pickedPart &&
              openPartEditor({ part: editablePart, layer: pickedPart.scope, ...editorOptions() })
            }
          >
            {t('parts.editor.editTicked')}
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={!editablePart}
            title={t('library.editTablesHint')}
            onClick={() =>
              editablePart && pickedPart && setTablesOf({ part: editablePart, layer: pickedPart.scope })
            }
          >
            {t('library.editTables')}
          </button>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.primary}
            disabled={!ready || toPromote.length === 0}
            title={t('library.promoteHint')}
            onClick={() => void promote()}
          >
            {t('library.promote', { count: toPromote.length })}
          </button>
          {confirmRemove ? (
            <>
              <button
                type="button"
                className={styles.dangerButton}
                disabled={!ready}
                onClick={() => void remove()}
              >
                {t('library.removeConfirm', { count: toRemove.length })}
              </button>
              <button type="button" className={styles.secondary} onClick={() => setConfirmRemove(false)}>
                {t('library.cancel')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.secondary}
              disabled={!ready || toRemove.length === 0}
              onClick={() => setConfirmRemove(true)}
            >
              {t('library.remove', { count: toRemove.length })}
            </button>
          )}
        </div>
        {replacing > 0 && <p className={dialog.hint}>{t('library.promoteReplaces', { count: replacing })}</p>}
        {confirmRemove && <p className={styles.warning}>{t('library.removeWarning')}</p>}
        {notice && (
          <p
            role={notice.tone === 'error' ? 'alert' : 'status'}
            className={notice.tone === 'error' ? styles.error : styles.ok}
          >
            {notice.text}
          </p>
        )}
      </Dialog>
      {tablesOf && (
        <PartTablesDialog part={tablesOf.part} layer={tablesOf.layer} onClose={() => setTablesOf(null)} />
      )}
    </>
  );
}
