// Lookup tables of one part, opened from the Library dialog (PRD §12.3, §12.4; M4 item 3, ADR-0051). The draft
// has its own undo history (Ctrl+Z here never reaches the project); saving writes the part, with its tables'
// rows sorted, to the user library (`library().savePart`) or to the open project's scoped parts.
import { parsePart, type LookupTable, type Part } from '@oet/tonnage-core';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { t } from '../app/i18n';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { commit, createHistory, redo, undo, type History } from '../store/history';
import { library, useLibraryStore } from '../store/library';
import { selectDoc, useProjectStore } from '../store/project';
import { savePartToProject } from './save';
import { LookupTablesEditor } from './LookupTablesEditor';
import { bumpPatch, partWithTables } from './model';
import styles from './LookupTablesEditor.module.css';

export type PartLayer = 'builtin' | 'library' | 'project';

export function PartTablesDialog({
  part,
  layer,
  onClose,
}: {
  part: Part;
  layer: PartLayer;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<History<readonly LookupTable[]>>(() =>
    createHistory<readonly LookupTable[]>(part.tables ?? []),
  );
  const [version, setVersion] = useState(part.version);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [savedTables, setSavedTables] = useState<readonly LookupTable[]>(part.tables ?? []);
  const [confirmClose, setConfirmClose] = useState(false);
  const versionId = useId();
  const doc = useProjectStore(selectDoc);
  const libParts = useLibraryStore((s) => s.parts);
  const libReady = useLibraryStore((s) => s.status === 'ready');

  const tables = history.present;
  const draft = useMemo(() => ({ ...part, tables: [...tables] }), [part, tables]);
  const dirty = tables !== savedTables;
  const inLibrary = libParts.some((p) => p.id === part.id && p.version === version);
  const inProject = doc?.scoped.parts.some((p) => p.id === part.id && p.version === version) ?? false;

  const onChange = (next: LookupTable[], key?: string) => {
    setHistory((h) => commit(h, next, { key, at: Date.now() }));
    setNotice(null);
    setConfirmClose(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.type === 'text') return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) setHistory(undo);
    else if ((key === 'z' && e.shiftKey) || key === 'y') setHistory(redo);
    else return;
    // The draft's history, never the project's (Workbench listens on window).
    e.preventDefault();
    e.stopPropagation();
  };

  const save = async (scope: 'library' | 'project') => {
    const out = partWithTables(part, tables, version.trim(), scope);
    const parsed = parsePart(out);
    if (!parsed.ok) {
      const list = parsed.diagnostics
        .filter((d) => d.severity === 'error')
        .slice(0, 3)
        .map((d) => d.message)
        .join('; ');
      setNotice({ tone: 'error', text: t('tables.save.invalid', { list }) });
      return;
    }
    setBusy(true);
    try {
      if (scope === 'library') await library()!.savePart(parsed.part);
      else savePartToProject({ ...parsed.part, scope: 'project' });
      setSavedTables(tables);
      setNotice({
        tone: 'ok',
        text: t(scope === 'library' ? 'tables.save.savedLibrary' : 'tables.save.savedProject', {
          id: part.id,
          version: out.version,
        }),
      });
    } catch (e) {
      setNotice({
        tone: 'error',
        text: t('tables.save.failed', { reason: e instanceof Error ? e.message : String(e) }),
      });
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (dirty && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  return (
    <Dialog
      title={t('tables.title', { part: part.name })}
      onClose={close}
      testId="part-tables-dialog"
      size="wide"
      footer={
        <>
          <span className={dialog.footerNote}>
            {part.id} · {layer}
          </span>
          {confirmClose ? (
            <>
              <span className={styles.warning}>{t('tables.save.unsaved')}</span>
              <button type="button" className={styles.dangerButton} onClick={onClose}>
                {t('tables.save.discard')}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className={styles.secondary}
            disabled={!libReady || busy}
            onClick={() => void save('library')}
          >
            {t('tables.save.toLibrary')}
          </button>
          {doc && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => void save('project')}
            >
              {t('tables.save.toProject')}
            </button>
          )}
          <button type="button" className={styles.primary} onClick={close}>
            {t('tables.save.close')}
          </button>
        </>
      }
    >
      <div onKeyDown={onKeyDown} className={styles.detail}>
        <p className={dialog.hint}>{t('tables.intro')}</p>
        <LookupTablesEditor part={draft} onChange={onChange} />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={history.past.length === 0}
            onClick={() => setHistory(undo)}
          >
            {t('tables.save.undo')}
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={history.future.length === 0}
            onClick={() => setHistory(redo)}
          >
            {t('tables.save.redo')}
          </button>
          <span className={styles.spacer} />
          <label className={styles.tryField} htmlFor={versionId} title={t('tables.save.versionHint')}>
            {t('tables.save.version')}
            <input
              id={versionId}
              type="text"
              value={version}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setVersion(e.target.value)}
            />
          </label>
          <button type="button" className={styles.secondary} onClick={() => setVersion(bumpPatch(version))}>
            {t('tables.save.bump', { version: bumpPatch(version) })}
          </button>
        </div>
        {layer === 'builtin' && <p className={dialog.hint}>{t('tables.save.builtinCopy')}</p>}
        {inLibrary && (
          <p className={dialog.hint}>{t('tables.save.replacesLibrary', { id: part.id, version })}</p>
        )}
        {inProject && (
          <p className={dialog.hint}>{t('tables.save.replacesProject', { id: part.id, version })}</p>
        )}
        {notice && (
          <p role={notice.tone === 'error' ? 'alert' : 'status'} className={styles[notice.tone]}>
            {notice.text}
          </p>
        )}
      </div>
    </Dialog>
  );
}
