// Hairpin / double-pipe quick-start form (PRD §9.7, §11, ADR-0087) in the quick-start dialog's chrome: leg length,
// inner and outer pipe size and schedule, annulus nozzle size, flange class, closure thickness and the two fluid
// densities. Lengths and densities parse and display through the kernel's units/; NPS as the piping grid reads them.
// Enter creates, Esc cancels.
import { display, parse, unitLabel, type Quantity } from '@oet/tonnage-core';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import { nextTag } from '../store/defaults';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  defaultHairpinQuickStart,
  hairpinQuickStartEquipment,
  validateHairpinQuickStart,
  type HairpinQuickStartErrors,
  type HairpinQuickStartField,
  type HairpinQuickStartInput,
} from './hairpinQuickstart';
import { QuickStartField } from './QuickStartField';
import { parseNps } from './pipeSize';
import { formatNps } from './sectionTable';
import { useQuickStartDialogKeys } from './useQuickStartDialogKeys';
import styles from './QuickStartDialog.module.css';

type QuantityField = 'legLength' | 'closureThickness' | 'tubeDensity' | 'shellDensity';
type NpsField = 'innerNps' | 'outerNps' | 'nozzleNps';
type TypedField = QuantityField | NpsField | 'flangeClass';
const QUANTITY: Readonly<Record<QuantityField, Quantity>> = {
  legLength: 'length',
  closureThickness: 'thickness',
  tubeDensity: 'density',
  shellDensity: 'density',
};
const isQuantity = (f: TypedField): f is QuantityField => f in QUANTITY;

export function HairpinQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId =
    target?.subCategoryId ??
    groups.find((g) => /hairpin|double.?pipe|exchanger/i.test(g.name))?.id ??
    groups[0]?.id;

  const [input, setInput] = useState<HairpinQuickStartInput>(() =>
    defaultHairpinQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
  );
  const show = (f: TypedField, v: number): string => {
    if (f === 'flangeClass') return String(v);
    if (!isQuantity(f)) return formatNps(v);
    return display(
      v,
      QUANTITY[f],
      unitSystem,
      doc?.settings.rounding ? { rounding: doc.settings.rounding } : {},
    ).text.replace(/\s/g, '');
  };
  const typed: readonly TypedField[] = [
    'legLength',
    'innerNps',
    'outerNps',
    'nozzleNps',
    'flangeClass',
    'closureThickness',
    'tubeDensity',
    'shellDensity',
  ];
  const [texts, setTexts] = useState<Record<TypedField, string>>(
    () => Object.fromEntries(typed.map((f) => [f, show(f, input[f])])) as Record<TypedField, string>,
  );
  const [parseErrors, setParseErrors] = useState<Partial<Record<TypedField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<HairpinQuickStartField>>(new Set());
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(close);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, [dialogRef]);

  const errors: HairpinQuickStartErrors = { ...validateHairpinQuickStart(input), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: HairpinQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: HairpinQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  const setTyped = (f: TypedField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    let r: { ok: true; value: number } | { ok: false; message: string };
    if (isQuantity(f)) r = parse(text, QUANTITY[f], unitSystem);
    else {
      const n = f === 'flangeClass' ? Number(text.trim()) : parseNps(text);
      r =
        text.trim() !== '' && n !== undefined && Number.isFinite(n)
          ? { ok: true, value: n }
          : { ok: false, message: t('quickstart.error.positive') };
    }
    if (r.ok) {
      const value = r.value;
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: value }));
    } else {
      const message = r.message;
      setParseErrors((s) => ({ ...s, [f]: message }));
    }
  };

  const ready = doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    insert(hairpinQuickStartEquipment(input, { newId, subCategoryId }));
    close();
  };

  const typedInput = (f: TypedField, label: StringKey, title?: StringKey) => (
    <QuickStartField
      label={t(label)}
      {...(isQuantity(f) && { unit: unitLabel(QUANTITY[f], unitSystem) })}
      error={shown(f)}
      {...(title && { title: t(title, unitVars(unitSystem)) })}
    >
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={`${styles.input} ${styles.num}`}
          inputMode="decimal"
          value={texts[f]}
          aria-invalid={shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => setTyped(f, e.target.value)}
        />
      )}
    </QuickStartField>
  );

  const textInput = (f: 'innerSchedule' | 'outerSchedule', label: StringKey) => (
    <QuickStartField label={t(label)} error={shown(f)}>
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={styles.input}
          value={input[f]}
          aria-invalid={shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => {
            touch(f);
            setInput((s) => ({ ...s, [f]: e.target.value }));
          }}
        />
      )}
    </QuickStartField>
  );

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
            {t('template.hairpin.hint')}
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
          <QuickStartField label={t('quickstart.tag')} error={shown('tag')} wide>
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
          {typedInput('legLength', 'template.hairpin.legLength', 'template.hairpin.legLengthHint')}
          {typedInput('closureThickness', 'template.hairpin.closureThickness')}
          {typedInput('innerNps', 'template.hairpin.innerNps')}
          {textInput('innerSchedule', 'template.hairpin.innerSchedule')}
          {typedInput('outerNps', 'template.hairpin.outerNps')}
          {textInput('outerSchedule', 'template.hairpin.outerSchedule')}
          {typedInput('nozzleNps', 'template.hairpin.nozzleNps')}
          {typedInput('flangeClass', 'template.hairpin.flangeClass', 'template.hairpin.flangeClassHint')}
          {typedInput('tubeDensity', 'template.hairpin.tubeDensity')}
          {typedInput('shellDensity', 'template.hairpin.shellDensity')}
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
