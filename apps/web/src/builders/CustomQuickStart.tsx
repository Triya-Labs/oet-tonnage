// Custom equipment quick-start form (PRD §11, ADR-0081): tag, description, a lump weight per bucket, the maturity tag
// and notes, in the quick-start dialog's chrome. Weights parse and display through the kernel's units/ like the other
// forms; Enter creates, Esc cancels.
import { BUCKETS, MATURITIES, parse, unitLabel, type Bucket, type Maturity } from '@oet/tonnage-core';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../app/i18n';
import { nextTag } from '../store/defaults';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { WEIGHT_KINDS } from '../workbench/weights';
import {
  customQuickStartEquipment,
  defaultCustomQuickStart,
  validateCustomQuickStart,
  type CustomQuickStartField,
  type CustomQuickStartInput,
} from './customQuickstart';
import { QuickStartField } from './QuickStartField';
import { useQuickStartDialogKeys } from './useQuickStartDialogKeys';
import styles from './QuickStartDialog.module.css';

export function CustomQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId = target?.subCategoryId ?? groups[0]?.id;

  const [input, setInput] = useState<CustomQuickStartInput>(() =>
    defaultCustomQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
  );
  // Weights are typed as text: blank = the bucket is not weighed; a unit suffix ("12 t", "26000 lb") is accepted.
  const [texts, setTexts] = useState<Partial<Record<Bucket, string>>>({});
  const [parseErrors, setParseErrors] = useState<Partial<Record<CustomQuickStartField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<CustomQuickStartField>>(new Set());
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(close);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, [dialogRef]);

  const errors = { ...validateCustomQuickStart(input), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: CustomQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: CustomQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  const setLump = (b: Bucket, text: string) => {
    const field = `lump.${b}` as const;
    setTexts((s) => ({ ...s, [b]: text }));
    touch(field);
    const drop = ({ [field]: _drop, ...rest }: Partial<Record<CustomQuickStartField, string>>) => rest;
    if (text.trim() === '') {
      setParseErrors(drop);
      setInput((s) => {
        const { [b]: _gone, ...lump } = s.lump;
        return { ...s, lump };
      });
      return;
    }
    const r = parse(text, 'itemMass', unitSystem);
    if (r.ok) {
      setParseErrors(drop);
      setInput((s) => ({ ...s, lump: { ...s.lump, [b]: r.value } }));
    } else {
      setParseErrors((s) => ({ ...s, [field]: r.message }));
    }
  };

  const ready = doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    insert(customQuickStartEquipment(input, { newId, subCategoryId }));
    close();
  };

  const massUnit = unitLabel('itemMass', unitSystem);
  const lumpError = shown('lump');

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
            {t('template.custom.hint')}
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
          <QuickStartField label={t('quickstart.tag')} error={shown('tag')}>
            {({ inputId, errorId }) => (
              <input
                id={inputId}
                name="tag"
                className={styles.input}
                value={input.tag}
                aria-invalid={shown('tag') ? true : undefined}
                aria-describedby={errorId}
                onChange={(e) => {
                  touch('tag');
                  setInput((s) => ({ ...s, tag: e.target.value }));
                }}
              />
            )}
          </QuickStartField>
          <QuickStartField label={t('template.custom.description')} error={undefined}>
            {({ inputId }) => (
              <input
                id={inputId}
                name="description"
                className={styles.input}
                value={input.description}
                placeholder={t('template.custom.descriptionPlaceholder')}
                onChange={(e) => setInput((s) => ({ ...s, description: e.target.value }))}
              />
            )}
          </QuickStartField>
          {BUCKETS.map((b) => (
            <QuickStartField
              key={b}
              label={t(WEIGHT_KINDS.find((w) => w.id === b)!.label)}
              unit={massUnit}
              error={shown(`lump.${b}`)}
            >
              {({ inputId, errorId }) => (
                <input
                  id={inputId}
                  name={`lump-${b}`}
                  className={`${styles.input} ${styles.num}`}
                  inputMode="decimal"
                  value={texts[b] ?? ''}
                  aria-invalid={shown(`lump.${b}`) ? true : undefined}
                  aria-describedby={errorId}
                  onChange={(e) => setLump(b, e.target.value)}
                />
              )}
            </QuickStartField>
          ))}
          <QuickStartField label={t('equipment.maturity')} error={undefined}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="maturity"
                className={styles.input}
                value={input.maturity}
                onChange={(e) => setInput((s) => ({ ...s, maturity: e.target.value as Maturity }))}
              >
                {MATURITIES.map((m) => (
                  <option key={m} value={m}>
                    {t(`maturity.${m}`)}
                  </option>
                ))}
              </select>
            )}
          </QuickStartField>
          <QuickStartField label={t('template.custom.notes')} error={undefined} wide>
            {({ inputId }) => (
              <textarea
                id={inputId}
                name="notes"
                className={styles.input}
                rows={2}
                value={input.notes}
                onChange={(e) => setInput((s) => ({ ...s, notes: e.target.value }))}
              />
            )}
          </QuickStartField>
          {lumpError && (
            <span className={`${styles.error} ${styles.wide}`} role="alert">
              {lumpError}
            </span>
          )}
          <div className={`${styles.actions} ${styles.wide}`}>
            <span className={styles.spacer} />
            <button type="button" className={styles.button} onClick={close}>
              {t('quickstart.cancel')}
            </button>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              disabled={!ready || (submitted && hasErrors)}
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
