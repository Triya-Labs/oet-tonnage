// Import package (PRD §18): pick a `.tonnage.zip`, see who sent it and what it holds, then open it as a new
// project or add its equipment to the open project (merge as a new revision, or copy). Custom data lands
// project-scoped; nothing enters the global library (KERNEL §18.4). Standard packs the package carries are
// installed in this browser when no version of them is installed yet (ADR-0053).
import type { Diagnostic, ImportMode } from '@oet/tonnage-core';
import { useId, useState } from 'react';
import { t } from '../app/i18n';
import { loadEnvironment } from '../datasets/environment';
import { mintId as newId, selectDoc, useProjectStore } from '../store/project';
import { packService, usePacksStore } from '../store/packs';
import { projectFiles } from '../store/projectFiles';
import { flushActiveSession } from '../store/session';
import { importIntoProject, openAsProject, previewImport, type ImportPreview } from './actions';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';
import { Diagnostics } from './Diagnostics';

type Destination = 'new' | 'current';

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const current = useProjectStore(selectDoc);
  const fileId = useId();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [destination, setDestination] = useState<Destination>('new');
  const [keepBoth, setKeepBoth] = useState(true);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [result, setResult] = useState<{ count: number; diagnostics: Diagnostic[] } | null>(null);

  const read = async (file: File | undefined) => {
    setPreview(null);
    setError(null);
    if (!file) return;
    setReading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const [{ env }, localProjectIds] = await Promise.all([
        loadEnvironment(),
        projectFiles()?.localProjectIds() ?? Promise.resolve(new Set<string>()),
      ]);
      const r = await previewImport(bytes, file.name, { env, current, localProjectIds });
      if (!r.ok) {
        setError(t('import.unreadable', { reason: r.message }));
        return;
      }
      setPreview(r.preview);
      setDestination(r.preview.manifest.kind === 'equipment' && current ? 'current' : 'new');
    } catch (e) {
      setError(t('import.unreadable', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setReading(false);
    }
  };

  const copyName = preview ? t('import.copyName', { name: preview.project.name }) : '';

  const submit = async () => {
    if (!preview) return;
    if (preview.packs.length) await packService()?.installCarried(preview.packs, preview.fileName);
    const files = projectFiles();
    const store = useProjectStore.getState();
    if (destination === 'current' && current) {
      const r = importIntoProject(current, preview, { mode, now: Date.now(), newId });
      store.edit(() => r.project);
      const first = r.added[0] ?? r.merged[0] ?? r.copied[0]?.to;
      if (first) store.selectEquipment(first);
      const notable = r.diagnostics.filter((d) => d.severity !== 'info');
      const count = r.added.length + r.merged.length + r.copied.length;
      if (notable.length === 0) onClose();
      else setResult({ count, diagnostics: notable });
      return;
    }
    await flushActiveSession();
    const copy = preview.localCopy && keepBoth;
    if (preview.localCopy && !keepBoth) await files?.backupStoredProject(preview.project.id);
    const doc = openAsProject(preview, copy ? { newProjectId: newId(), name: copyName } : {});
    store.open(doc);
    await files?.recordImport(doc.id);
    onClose();
  };

  if (result) {
    return (
      <Dialog
        title={t('import.title')}
        onClose={onClose}
        testId="import-dialog"
        footer={
          <button type="button" className={styles.primary} onClick={onClose} autoFocus>
            {t('package.close')}
          </button>
        }
      >
        <p role="status">{t('import.done', { count: result.count })}</p>
        <Diagnostics items={result.diagnostics} />
      </Dialog>
    );
  }

  const m = preview?.manifest;
  const installedPacks = usePacksStore.getState().installed;
  const packsToInstall = (preview?.packs ?? []).filter(
    (p) => !installedPacks.some((i) => i.pack.id === p.id),
  );
  const packsKept = (preview?.packs ?? []).flatMap((p) => {
    const have = installedPacks.find((i) => i.pack.id === p.id)?.pack;
    return have && have.version !== p.version
      ? [{ id: p.id, version: p.version, installed: have.version }]
      : [];
  });
  const collisions = new Set(preview?.collisions ?? []);
  return (
    <Dialog
      title={t('import.title')}
      onClose={onClose}
      testId="import-dialog"
      footer={
        <>
          <button type="button" className={styles.secondary} onClick={onClose}>
            {t('package.cancel')}
          </button>
          <button type="button" className={styles.primary} disabled={!preview} onClick={() => void submit()}>
            {t('import.submit')}
          </button>
        </>
      }
    >
      <div className={styles.field}>
        <label htmlFor={fileId}>{t('import.file')}</label>
        <input
          id={fileId}
          type="file"
          accept=".zip,application/zip"
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </div>
      {reading && <p role="status">{t('import.reading')}</p>}
      {error && (
        <p className={styles.alert} role="alert">
          {error}
        </p>
      )}
      {preview && m && (
        <>
          {preview.tampered && (
            <p className={styles.alert} role="alert">
              {t('import.tampered')}
            </p>
          )}
          <dl className={styles.summary}>
            <dt>{t('import.from')}</dt>
            <dd>{[m.sender.name, m.sender.company].filter(Boolean).join(', ')}</dd>
            <dt>{t('import.exportedAt')}</dt>
            <dd>{formatTime(m.exportedAt)}</dd>
            <dt>{t('import.kind')}</dt>
            <dd>
              {t(`import.kind.${m.kind}`)} · {preview.project.name}
              {m.stripped.cost && <span className={styles.muted}> · {t('import.costStripped')}</span>}
            </dd>
            <dt>{t('import.appVersion')}</dt>
            <dd>{m.appVersion}</dd>
            <dt>{t('import.equipment')}</dt>
            <dd>
              <ul className={styles.items} data-testid="import-equipment">
                {preview.project.equipment.map((e) => (
                  <li key={e.id}>
                    <span className={styles.tag}>{e.tag}</span>
                    {e.service && <span className={styles.muted}> · {e.service}</span>}
                    {destination === 'current' && collisions.has(e.id) && (
                      <span className={styles.muted}> · {t('import.inProject')}</span>
                    )}
                  </li>
                ))}
              </ul>
            </dd>
          </dl>
          {packsToInstall.length > 0 && (
            <p className={styles.hint} data-testid="import-packs">
              {t('import.packsInstall', {
                list: packsToInstall.map((p) => `${p.name} v${p.version}`).join(', '),
              })}
            </p>
          )}
          {packsKept.map((k) => (
            <p key={k.id} className={styles.hint}>
              {t('import.packsKept', k)}
            </p>
          ))}
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t('import.destination')}</legend>
            <label className={styles.choice}>
              <input
                type="radio"
                name="import-destination"
                checked={destination === 'new'}
                onChange={() => setDestination('new')}
              />
              {t('import.asNew')}
            </label>
            {destination === 'new' && preview.localCopy && (
              <div className={styles.nested}>
                <p className={styles.hint}>{t('import.localCopy')}</p>
                <label className={styles.choice}>
                  <input
                    type="radio"
                    name="import-local"
                    checked={keepBoth}
                    onChange={() => setKeepBoth(true)}
                  />
                  {t('import.keepBoth', { name: copyName })}
                </label>
                <label className={styles.choice}>
                  <input
                    type="radio"
                    name="import-local"
                    checked={!keepBoth}
                    onChange={() => setKeepBoth(false)}
                  />
                  {t('import.replace')}
                </label>
              </div>
            )}
            {current && (
              <label className={styles.choice}>
                <input
                  type="radio"
                  name="import-destination"
                  checked={destination === 'current'}
                  onChange={() => setDestination('current')}
                />
                {t('import.intoCurrent', { name: current.name })}
              </label>
            )}
            {destination === 'current' && collisions.size > 0 && (
              <div className={styles.nested}>
                <p className={styles.hint}>{t('import.collisions', { count: collisions.size })}</p>
                <label className={styles.choice}>
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                  />
                  {t('import.merge')}
                </label>
                <label className={styles.choice}>
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'copy'}
                    onChange={() => setMode('copy')}
                  />
                  {t('import.copy')}
                </label>
              </div>
            )}
          </fieldset>
          <Diagnostics items={preview.diagnostics} />
        </>
      )}
    </Dialog>
  );
}
