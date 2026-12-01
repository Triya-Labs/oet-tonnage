// Standard packs dialog (PRD §12.5, M4 item 4, ADR-0053): the packs installed in this browser and the packs the
// open project references, in one EditableTable. "Use" turns a pack on or off for the open project
// (`scoped.packs`, an undoable project edit); "Select" + Remove uninstalls packs; "Install pack file…" reads a
// pack file and validates it with the kernel's `loadPack` before it is stored. The kernel applies a used pack
// (its tables replace same-named part tables, its parts join the pack layer); this dialog never weighs anything.
import type { PackRef } from '@oet/tonnage-core';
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
import styles from '../library/LibraryDialog.module.css';
import { packService, usePacksStore } from '../store/packs';
import { selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { packRows, readPackFiles, repinPack, setPackUse, type PackRow, type PickedFile } from './model';

interface Row extends PackRow {
  use: boolean;
  selected: boolean;
}

const statusText = (r: PackRow) => t(`packs.status.${r.status}` as StringKey, { pinned: r.pinned ?? '' });
const statusHint = (r: PackRow) => t(`packs.status.${r.status}Hint` as StringKey);

function columns(withProject: boolean): Column<Row>[] {
  const text = (id: string, header: StringKey, width: number, get: (r: Row) => string) => ({
    ...computedColumn<Row>({ id, header: t(header), width, get, basis: () => undefined }),
    align: 'start' as const,
  });
  return [
    ...(withProject
      ? [
          checkboxColumn<Row>({
            id: 'use',
            header: t('packs.col.use'),
            description: t('packs.col.useHint'),
            width: 56,
            field: 'use',
          }),
        ]
      : []),
    checkboxColumn<Row>({
      id: 'selected',
      header: t('packs.col.select'),
      description: t('packs.col.selectHint'),
      width: 64,
      field: 'selected',
    }),
    text('id', 'packs.col.id', 140, (r) => r.id),
    text('name', 'packs.col.name', 170, (r) => r.name),
    text('version', 'packs.col.version', 80, (r) => r.version),
    text('contents', 'packs.col.contents', 130, (r) =>
      r.installed ? t('packs.contents', { tables: r.tables, parts: r.parts }) : '',
    ),
    text('attribution', 'packs.col.attribution', 170, (r) => r.attribution),
    text('license', 'packs.col.license', 80, (r) => r.license),
    {
      ...computedColumn<Row>({
        id: 'status',
        header: t('packs.col.status'),
        width: 150,
        get: (r) => statusText(r),
        basis: (r) => statusHint(r),
      }),
      align: 'start',
    },
  ];
}

type Notice = { tone: 'ok' | 'error'; text: string } | null;

async function pickedFiles(list: FileList | null): Promise<PickedFile[]> {
  return Promise.all([...(list ?? [])].map(async (f) => ({ name: f.name, text: await f.text() })));
}

export function PacksDialog() {
  const setPacksOpen = useUiStore((s) => s.setPacksOpen);
  const close = () => setPacksOpen(false);
  const doc = useProjectStore(selectDoc);
  const store = usePacksStore();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [useOnInstall, setUseOnInstall] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const useOnInstallId = useId();

  const refs = doc?.scoped.packs ?? null;
  const all = useMemo(() => packRows(store.installed, refs), [store.installed, refs]);
  const rows = useMemo<Row[]>(
    () => all.map((r) => ({ ...r, use: r.status !== 'installed', selected: selected.has(r.rowId) })),
    [all, selected],
  );
  const hasDoc = doc !== null;
  const cols = useMemo(() => columns(hasDoc), [hasDoc]);

  const toRemove = all.filter((r) => r.installed && selected.has(r.rowId));
  const ready = store.status === 'ready' && !busy;
  const usedCount = all.filter((r) => r.status === 'used' || r.status === 'used-other-version').length;

  const editPacks = (recipe: (refs: PackRef[]) => PackRef[]) =>
    useProjectStore
      .getState()
      .edit((d) => ({ ...d, scoped: { ...d.scoped, packs: recipe(d.scoped.packs) } }), 'scoped.packs');

  const onChange = (next: Row[], change: TableChange) => {
    if (change.type === 'delete') {
      const s = new Set(selected);
      s.delete(change.rowId);
      setSelected(s);
      return;
    }
    const s = new Set(selected);
    for (const r of next) {
      if (r.selected) s.add(r.rowId);
      else s.delete(r.rowId);
    }
    setSelected(s);
    setConfirmRemove(false);
    // "Use" ticks: turn a pack on (pinned to the installed version) or off for the open project.
    for (const r of next) {
      const was = rows.find((x) => x.rowId === r.rowId);
      if (!was || was.use === r.use) continue;
      const installed = store.installed.find((i) => i.pack.id === r.id)?.pack;
      if (r.use && installed) editPacks((p) => setPackUse(p, installed, true));
      else if (!r.use) editPacks((p) => p.filter((x) => x.packId !== r.id));
    }
  };

  const install = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = await pickedFiles(e.target.files);
    e.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const read = readPackFiles(files);
      if (!read.ok) {
        setNotice({ tone: 'error', text: t('packs.installFailed', { reason: read.message }) });
        return;
      }
      const { pack } = read;
      const plan = await packService()!.install(pack, files.map((f) => f.name).join(', '));
      const vars = { name: pack.name, version: pack.version };
      let text: string;
      if (plan.kind === 'same') text = t('packs.same', vars);
      else if (plan.kind === 'replace') {
        text = t('packs.replaced', { ...vars, previous: plan.previous });
        const docNow = selectDoc(useProjectStore.getState());
        if (docNow && repinPack(docNow.scoped.packs, pack)) editPacks((p) => repinPack(p, pack) ?? p);
      } else if (doc && useOnInstall) {
        editPacks((p) => setPackUse(p, pack, true));
        text = t('packs.installedUsed', vars);
      } else text = t('packs.installed', vars);
      const warnings = read.diagnostics.filter((d) => d.severity === 'warning');
      if (warnings.length)
        text += ` ${t('packs.warnings', {
          count: warnings.length,
          list: warnings
            .slice(0, 3)
            .map((d) => d.message)
            .join('; '),
        })}`;
      setNotice({ tone: 'ok', text });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: t('packs.failed', { reason: err instanceof Error ? err.message : String(err) }),
      });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await packService()!.remove(toRemove.map((r) => r.id));
      setNotice({ tone: 'ok', text: t('packs.removed', { count: toRemove.length }) });
      setSelected(new Set());
    } catch (err) {
      setNotice({
        tone: 'error',
        text: t('packs.failed', { reason: err instanceof Error ? err.message : String(err) }),
      });
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  return (
    <Dialog
      title={t('packs.title')}
      onClose={close}
      testId="packs-dialog"
      size="wide"
      footer={
        <>
          <span className={dialog.footerNote} data-testid="packs-counts">
            {t('packs.counts', { installed: store.installed.length, used: usedCount })}
          </span>
          <button
            type="button"
            className={styles.secondary}
            disabled={!ready}
            title={t('packs.installHint')}
            onClick={() => fileInput.current?.click()}
          >
            {t('packs.install')}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,.csv,application/json,text/csv"
            multiple
            hidden
            aria-label={t('packs.install')}
            data-testid="packs-install-input"
            onChange={(e) => void install(e)}
          />
          <button type="button" className={styles.primary} onClick={close}>
            {t('packs.close')}
          </button>
        </>
      }
    >
      <p className={dialog.hint}>{t('packs.intro')}</p>
      {!doc && <p className={dialog.hint}>{t('packs.noProject')}</p>}
      {store.status === 'loading' && <p className={dialog.hint}>{t('packs.loading')}</p>}
      {store.status === 'unavailable' && (
        <p role="alert" className={styles.error}>
          {t('packs.unavailable', { reason: store.error ?? '' })}
        </p>
      )}
      {store.problems.length > 0 && (
        <p role="alert" className={styles.error}>
          {t('packs.problems', { count: store.problems.length, list: store.problems.slice(0, 3).join('; ') })}
        </p>
      )}
      <div className={styles.table}>
        <EditableTable<Row>
          label={t('packs.table')}
          columns={cols}
          rows={rows}
          getRowId={(r) => r.rowId}
          onChange={onChange}
          fixedRows
          emptyHint={t('packs.empty')}
        />
      </div>
      <div className={styles.actions}>
        {doc && (
          <label className={dialog.choice} htmlFor={useOnInstallId}>
            <input
              id={useOnInstallId}
              type="checkbox"
              checked={useOnInstall}
              onChange={(e) => setUseOnInstall(e.target.checked)}
            />
            {t('packs.useOnInstall')}
          </label>
        )}
        <span className={styles.spacer} />
        <span className={styles.count} role="status">
          {t('packs.selected', { count: toRemove.length })}
        </span>
        {confirmRemove ? (
          <>
            <button
              type="button"
              className={styles.dangerButton}
              disabled={!ready}
              onClick={() => void remove()}
            >
              {t('packs.removeConfirm', { count: toRemove.length })}
            </button>
            <button type="button" className={styles.secondary} onClick={() => setConfirmRemove(false)}>
              {t('packs.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={styles.secondary}
            disabled={!ready || toRemove.length === 0}
            onClick={() => setConfirmRemove(true)}
          >
            {t('packs.remove', { count: toRemove.length })}
          </button>
        )}
      </div>
      {confirmRemove && <p className={styles.warning}>{t('packs.removeWarning')}</p>}
      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={notice.tone === 'error' ? styles.error : styles.ok}
          data-testid="packs-notice"
        >
          {notice.text}
        </p>
      )}
    </Dialog>
  );
}
