// "My templates" quick-start form (PRD §11, ADR-0095): pick a saved template, give the new equipment its tag, create.
// The model is copied with fresh ids; the project-scoped parts and specs the template needs come with it.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../app/i18n';
import { QuickStartField } from '../../builders/QuickStartField';
import { useQuickStartDialogKeys } from '../../builders/useQuickStartDialogKeys';
import styles from '../../builders/QuickStartDialog.module.css';
import { nextTag } from '../../store/defaults';
import { mintId, selectDoc, useProjectStore } from '../../store/project';
import { useUiStore } from '../../store/ui';
import { userTemplates, useUserTemplatesStore } from '../../store/userTemplates';
import { instantiateTemplate } from './model';

export function UserTemplateQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const { templates, status, problems } = useUserTemplatesStore();
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId = target?.subCategoryId ?? groups[0]?.id;

  const [pickedId, setPickedId] = useState<string | undefined>(undefined);
  const [tag, setTag] = useState(() => nextTag(doc?.equipment.map((e) => e.tag) ?? []));
  const [submitted, setSubmitted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(close);
  const titleId = useId();
  const hintId = useId();
  const listName = useId();

  const picked = templates.find((x) => x.id === pickedId) ?? templates[0];
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, [dialogRef]);

  const preview = useMemo(
    () =>
      picked && doc && subCategoryId
        ? instantiateTemplate(picked, {
            newId: mintId,
            subCategoryId,
            tag: tag.trim(),
            scoped: doc.scoped,
          })
        : undefined,
    [picked, doc, subCategoryId, tag],
  );

  const tagError = tag.trim() === '' ? t('equipment.tagRequired') : undefined;
  const ready = doc !== null && subCategoryId !== undefined && picked !== undefined;
  const create = () => {
    setSubmitted(true);
    if (tagError || !ready || !preview) return;
    // The preview's ids are fresh and unused elsewhere, so it is the equipment to insert.
    insert(preview.equipment, { parts: preview.parts, specs: preview.specs });
    close();
  };

  const remove = async () => {
    if (!picked) return;
    setConfirmDelete(false);
    setPickedId(undefined);
    await userTemplates()?.remove(picked.id);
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
            {t('quickstart.title')}
          </h2>
          <p id={hintId} className={styles.hint}>
            {t('template.mine.hint')}
          </p>
          {kindSwitch}
        </div>
        <form
          className={styles.grid}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          {status === 'unavailable' && (
            <p className={`${styles.error} ${styles.wide}`} role="alert">
              {t('template.mine.unavailable')}
            </p>
          )}
          {status === 'ready' && templates.length === 0 && (
            <p className={`${styles.hint} ${styles.wide}`}>{t('template.mine.empty')}</p>
          )}
          {problems.length > 0 && (
            <p className={`${styles.error} ${styles.wide}`} role="alert">
              {t('template.mine.problems', { list: problems.join('; ') })}
            </p>
          )}
          {templates.length > 0 && (
            <div className={`${styles.field} ${styles.wide}`}>
              <div className={styles.label} id={`${listName}-label`}>
                <span>{t('template.mine.list')}</span>
              </div>
              <div className={styles.templates} role="radiogroup" aria-labelledby={`${listName}-label`}>
                {templates.map((tpl) => (
                  <label key={tpl.id} title={tpl.description}>
                    <input
                      type="radio"
                      name={listName}
                      value={tpl.id}
                      checked={picked?.id === tpl.id}
                      onChange={() => {
                        setPickedId(tpl.id);
                        setConfirmDelete(false);
                      }}
                    />
                    {tpl.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          {picked && (
            <p className={`${styles.hint} ${styles.wide}`}>
              {t('template.mine.detail', {
                type: t(`type.${picked.equipment.type}`),
                maturity: t(`maturity.${picked.equipment.maturity}`),
              })}
              {picked.description ? ` · ${picked.description}` : ''}
              {picked.parts.length + picked.specs.length > 0
                ? ` · ${t('template.mine.usesParts', { n: picked.parts.length, m: picked.specs.length })}`
                : ''}
            </p>
          )}
          {preview && preview.kept.length > 0 && (
            <p className={`${styles.error} ${styles.wide}`} role="status">
              {t('template.mine.kept', { items: preview.kept.join(', ') })}
            </p>
          )}
          <QuickStartField label={t('quickstart.tag')} error={submitted ? tagError : undefined}>
            {({ inputId, errorId }) => (
              <input
                id={inputId}
                name="tag"
                className={styles.input}
                value={tag}
                aria-invalid={submitted && tagError ? true : undefined}
                aria-describedby={errorId}
                onChange={(e) => setTag(e.target.value)}
              />
            )}
          </QuickStartField>
          {confirmDelete && picked && (
            <div
              className={`${styles.field} ${styles.wide}`}
              role="alertdialog"
              aria-label={t('template.mine.delete')}
            >
              <span>{t('template.mine.deleteConfirm', { name: picked.name })}</span>
              <div className={styles.actions}>
                <button type="button" className={styles.button} onClick={() => setConfirmDelete(false)}>
                  {t('template.mine.deleteNo')}
                </button>
                <button type="button" className={styles.button} onClick={() => void remove()}>
                  {t('template.mine.deleteYes')}
                </button>
              </div>
            </div>
          )}
          <div className={`${styles.actions} ${styles.wide}`}>
            <button
              type="button"
              className={styles.link}
              disabled={!picked}
              onClick={() => setConfirmDelete(true)}
            >
              {t('template.mine.delete')}
            </button>
            <span className={styles.spacer} />
            <button type="button" className={styles.button} onClick={close}>
              {t('quickstart.cancel')}
            </button>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              disabled={!ready || (submitted && !!tagError)}
            >
              {t('quickstart.create')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
