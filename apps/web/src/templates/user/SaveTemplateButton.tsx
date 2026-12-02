// "Save as template" in the equipment header (PRD §11, ADR-0095): names the equipment's model as a user template kept in
// this browser. The dialog shows what travels with it (project-scoped parts and specs the equipment uses).
import type { Equipment } from '@oet/tonnage-core';
import { BookmarkPlus } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../app/i18n';
import { useQuickStartDialogKeys } from '../../builders/useQuickStartDialogKeys';
import styles from '../../builders/QuickStartDialog.module.css';
import { equipmentResult, useEvaluationStore } from '../../store/evaluation';
import { mintId, selectDoc, useProjectStore } from '../../store/project';
import { userTemplates, useUserTemplatesStore } from '../../store/userTemplates';
import { makeUserTemplate, scopedItemsUsed, templateNamed, templateNameError } from './model';
import buttonStyles from '../../revisions/Revisions.module.css';

export function SaveTemplateButton({ equipment }: { equipment: Equipment }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    ref.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={buttonStyles.trigger}
        title={t('template.save.buttonTitle')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <BookmarkPlus aria-hidden="true" />
        <span>{t('template.save.button')}</span>
      </button>
      {open && <SaveTemplateDialog key={equipment.id} equipment={equipment} onClose={close} />}
    </>
  );
}

function SaveTemplateDialog({ equipment, onClose }: { equipment: Equipment; onClose: () => void }) {
  const doc = useProjectStore(selectDoc);
  const result = useEvaluationStore((s) => (s.evaluated === doc ? s.result : null));
  const state = useUserTemplatesStore();
  const [name, setName] = useState(equipment.tag);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(onClose);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="templateName"]')?.focus();
  }, [dialogRef]);

  const evaluated = equipmentResult(result, equipment.id);
  const used = useMemo(
    () => (doc ? scopedItemsUsed(doc.scoped, equipment, evaluated) : { parts: [], specs: [] }),
    [doc, equipment, evaluated],
  );
  const existing = templateNamed(name, state.templates);
  const nameProblem = templateNameError(name);
  const available = state.status === 'ready' && userTemplates() !== undefined;

  const save = async () => {
    if (nameProblem || !available) return;
    setSaving(true);
    try {
      await userTemplates()!.save(
        makeUserTemplate({
          id: existing?.id ?? mintId(),
          name,
          description,
          savedAt: new Date().toISOString(),
          equipment,
          parts: used.parts,
          specs: used.specs,
        }),
      );
      onClose();
    } catch (e) {
      setError(t('template.save.failed', { message: e instanceof Error ? e.message : String(e) }));
      setSaving(false);
    }
  };

  return createPortal(
    <div className={styles.scrim}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        className={styles.dialog}
        onKeyDown={onKeyDown}
      >
        <div>
          <h2 id={titleId} className={styles.title}>
            {t('template.save.title')}
          </h2>
          <p id={hintId} className={styles.hint}>
            {t('template.save.hint')}
          </p>
        </div>
        <form
          className={styles.grid}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className={`${styles.field} ${styles.wide}`}>
            <label className={styles.label} htmlFor="template-name">
              <span>{t('template.save.name')}</span>
            </label>
            <input
              id="template-name"
              name="templateName"
              className={styles.input}
              value={name}
              aria-invalid={nameProblem ? true : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            {nameProblem && <span className={styles.error}>{t('template.save.nameRequired')}</span>}
            {existing && <span className={styles.hint}>{t('template.save.replaces')}</span>}
          </div>
          <div className={`${styles.field} ${styles.wide}`}>
            <label className={styles.label} htmlFor="template-description">
              <span>{t('template.save.description')}</span>
            </label>
            <input
              id="template-description"
              name="templateDescription"
              className={styles.input}
              value={description}
              placeholder={t('template.save.descriptionPlaceholder')}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <p className={`${styles.hint} ${styles.wide}`}>
            {evaluated
              ? t('template.save.includes', { n: used.parts.length, m: used.specs.length })
              : t('template.save.notEvaluated')}
          </p>
          {!available && (
            <span className={`${styles.error} ${styles.wide}`} role="alert">
              {t('template.save.unavailable')}
            </span>
          )}
          {error && (
            <span className={`${styles.error} ${styles.wide}`} role="alert">
              {error}
            </span>
          )}
          <div className={`${styles.actions} ${styles.wide}`}>
            <span className={styles.spacer} />
            <button type="button" className={styles.button} onClick={onClose}>
              {t('template.save.cancel')}
            </button>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              disabled={!!nameProblem || !available || saving}
            >
              {t('template.save.save')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
