// Export package (PRD §18): whole project or chosen equipment, optional "strip cost data", the sender
// profile, then a `.tonnage.zip` download. Works in every browser; a linked file (PRD §21) is the
// automatic alternative in Chrome and Edge.
import type { Diagnostic, EngineerProfile, PackageKind } from '@oet/tonnage-core';
import { useState } from 'react';
import { t } from '../app/i18n';
import { useEvaluationStore } from '../store/evaluation';
import { selectDoc, useProjectStore } from '../store/project';
import { projectFiles, useProjectFilesStore } from '../store/projectFiles';
import { loadEnvironment } from '../datasets/environment';
import { buildPackageFile, packageFileName } from './actions';
import { Dialog } from './Dialog';
import styles from './Dialog.module.css';
import { downloadBytes } from './download';
import { Diagnostics } from './Diagnostics';

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const doc = useProjectStore(selectDoc);
  const selectedId = useProjectStore((s) => s.selectedEquipmentId);
  const envReady = useEvaluationStore((s) => s.envStatus === 'ready');
  const profile = useProjectFilesStore((s) => s.profile);
  const [kind, setKind] = useState<PackageKind>('project');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(selectedId !== null ? [selectedId] : []),
  );
  const [stripCost, setStripCost] = useState(false);
  const [name, setName] = useState(profile?.name ?? '');
  const [company, setCompany] = useState(profile?.company ?? '');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ fileName?: string; diagnostics: Diagnostic[] } | null>(null);

  if (!doc) return null;
  // Nothing to strip without a rate card in the project or in an issued revision (ADR-0092).
  const hasCost = !!doc.settings.rateCard || doc.snapshots.some((s) => !!s.resolved.settings.rateCard);
  const equipmentIds = doc.equipment.filter((e) => chosen.has(e.id)).map((e) => e.id);
  const tags = doc.equipment.filter((e) => chosen.has(e.id)).map((e) => e.tag);
  const fileName = packageFileName(doc, kind, kind === 'equipment' ? tags : []);
  const problem = !envReady
    ? t('export.waitDatasets')
    : name.trim() === ''
      ? t('export.needName')
      : kind === 'equipment' && equipmentIds.length === 0
        ? t('export.needEquipment')
        : undefined;

  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      const sender: EngineerProfile = { ...profile, name: name.trim() };
      if (company.trim()) sender.company = company.trim();
      else delete sender.company;
      const files = projectFiles();
      await files?.saveProfile(sender);
      const { env } = await loadEnvironment();
      const r = await buildPackageFile(
        doc,
        { kind, equipmentIds, stripCost: hasCost && stripCost, sender, now: Date.now() },
        env,
      );
      if (!r.ok) {
        setDone({ diagnostics: r.diagnostics });
        return;
      }
      downloadBytes(r.bytes, r.fileName);
      await files?.recordExport(doc.id);
      const notable = r.diagnostics.filter((d) => d.severity !== 'info');
      if (notable.length === 0) onClose();
      else setDone({ fileName: r.fileName, diagnostics: notable });
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Dialog
        title={t('export.title')}
        onClose={onClose}
        testId="export-dialog"
        footer={
          <button type="button" className={styles.primary} onClick={onClose} autoFocus>
            {t('package.close')}
          </button>
        }
      >
        <p role="status">{done.fileName ? t('export.done', { file: done.fileName }) : t('export.failed')}</p>
        <Diagnostics items={done.diagnostics} />
      </Dialog>
    );
  }

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog
      title={t('export.title')}
      onClose={onClose}
      testId="export-dialog"
      footer={
        <>
          <span className={styles.footerNote} title={problem ?? fileName}>
            {problem ?? t('export.fileName', { file: fileName })}
          </span>
          <button type="button" className={styles.secondary} onClick={onClose}>
            {t('package.cancel')}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={problem !== undefined || busy}
            onClick={() => void submit()}
          >
            {t('export.submit')}
          </button>
        </>
      }
    >
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('export.scope')}</legend>
        <label className={styles.choice}>
          <input
            type="radio"
            name="export-scope"
            checked={kind === 'project'}
            onChange={() => setKind('project')}
          />
          {t('export.scopeProject', { count: doc.equipment.length })}
        </label>
        <label className={styles.choice}>
          <input
            type="radio"
            name="export-scope"
            checked={kind === 'equipment'}
            disabled={doc.equipment.length === 0}
            onChange={() => setKind('equipment')}
          />
          {t('export.scopeEquipment')}
        </label>
        {kind === 'equipment' && (
          <ul className={styles.list} aria-label={t('export.equipmentList')}>
            {doc.equipment.map((e) => (
              <li key={e.id}>
                <label className={styles.choice}>
                  <input type="checkbox" checked={chosen.has(e.id)} onChange={() => toggle(e.id)} />
                  <span className={styles.tag}>{e.tag}</span>
                  {e.service && <span className={styles.muted}>{e.service}</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <div className={styles.fieldset}>
        <label className={styles.choice}>
          <input
            type="checkbox"
            checked={hasCost && stripCost}
            disabled={!hasCost}
            onChange={(e) => setStripCost(e.target.checked)}
          />
          {t('export.stripCost')}
        </label>
        <p className={styles.hint}>{hasCost ? t('export.stripCostHint') : t('export.stripCostNone')}</p>
      </div>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t('export.sender')}</legend>
        <div className={styles.row}>
          <label className={styles.field}>
            {t('export.preparedBy')}
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </label>
          <label className={styles.field}>
            {t('export.company')}
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              autoComplete="organization"
            />
          </label>
        </div>
        <p className={styles.hint}>{t('export.senderHint')}</p>
      </fieldset>
    </Dialog>
  );
}
