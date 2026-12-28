// Storage sphere quick-start form (PRD §11, ADR-0083) in the quick-start dialog's chrome: inside diameter and shell
// thickness, column count and section, equator height, bracing section. Column count and equator height follow the
// shell size (the kernel's `sphereDefaultSupports`) until the user types them. Lengths parse and display through the
// kernel's units/ like the other forms; Enter creates, Esc cancels.
import { display, parse, unitLabel } from '@oet/tonnage-core';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../app/i18n';
import { unitVars } from '../app/unitText';
import { SectionList } from '../components/SectionList';
import { nextTag } from '../store/defaults';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  defaultSphereQuickStart,
  sphereQuickStartEquipment,
  sphereSupportDefaults,
  validateSphereQuickStart,
  type SphereQuickStartErrors,
  type SphereQuickStartField,
  type SphereQuickStartInput,
} from './sphereQuickstart';
import { QuickStartField } from './QuickStartField';
import { useQuickStartDialogKeys } from './useQuickStartDialogKeys';
import styles from './QuickStartDialog.module.css';

type LengthField = 'insideDiameter' | 'thickness' | 'equatorHeight';
const quantityOf = (f: LengthField) => (f === 'thickness' ? 'thickness' : 'length');

export function SphereQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId =
    target?.subCategoryId ?? groups.find((g) => /sphere/i.test(g.name))?.id ?? groups[0]?.id;

  const [input, setInput] = useState<SphereQuickStartInput>(() =>
    defaultSphereQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
  );
  const show = (v: number, f: LengthField) =>
    display(
      v,
      quantityOf(f),
      unitSystem,
      doc?.settings.rounding ? { rounding: doc.settings.rounding } : {},
    ).text.replace(/\s/g, '');
  const [texts, setTexts] = useState<Record<LengthField | 'columnCount', string>>(() => ({
    insideDiameter: show(input.insideDiameter, 'insideDiameter'),
    thickness: show(input.thickness, 'thickness'),
    equatorHeight: show(input.equatorHeight, 'equatorHeight'),
    columnCount: String(input.columnCount),
  }));
  const [parseErrors, setParseErrors] = useState<Partial<Record<LengthField | 'columnCount', string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<SphereQuickStartField>>(new Set());
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(close);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, [dialogRef]);

  const errors: SphereQuickStartErrors = { ...validateSphereQuickStart(input), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: SphereQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: SphereQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  /** A new shell size re-derives the column count and equator height the user has not typed. */
  const follow = (next: SphereQuickStartInput) => {
    const d = sphereSupportDefaults(next.insideDiameter, next.thickness);
    const out = { ...next };
    if (!touched.has('columnCount') && d.columnCount !== undefined) out.columnCount = d.columnCount;
    if (!touched.has('equatorHeight') && d.equatorHeight !== undefined) out.equatorHeight = d.equatorHeight;
    setTexts((s) => ({
      ...s,
      ...(!touched.has('columnCount') && { columnCount: String(out.columnCount) }),
      ...(!touched.has('equatorHeight') && { equatorHeight: show(out.equatorHeight, 'equatorHeight') }),
    }));
    return out;
  };

  const setLength = (f: LengthField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    const r = parse(text, quantityOf(f), unitSystem);
    if (r.ok) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => {
        const next = { ...s, [f]: r.value };
        return f === 'equatorHeight' ? next : follow(next);
      });
    } else {
      setParseErrors((s) => ({ ...s, [f]: r.message }));
    }
  };

  const setCount = (text: string) => {
    setTexts((s) => ({ ...s, columnCount: text }));
    touch('columnCount');
    const n = Number(text.trim());
    if (text.trim() === '' || !Number.isFinite(n)) {
      setParseErrors((s) => ({ ...s, columnCount: t('template.sphere.error.columnCount') }));
      return;
    }
    setParseErrors(({ columnCount: _drop, ...rest }) => rest);
    setInput((s) => ({ ...s, columnCount: n }));
  };

  const ready = doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    insert(sphereQuickStartEquipment(input, { newId, subCategoryId }));
    close();
  };

  const lengthInput = (f: LengthField, label: Parameters<typeof t>[0], title?: Parameters<typeof t>[0]) => (
    <QuickStartField
      label={t(label)}
      unit={unitLabel(quantityOf(f), unitSystem)}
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
          onChange={(e) => setLength(f, e.target.value)}
        />
      )}
    </QuickStartField>
  );

  const textInput = (
    f: 'columnSection' | 'bracingSection',
    label: Parameters<typeof t>[0],
    placeholder?: string,
  ) => (
    <QuickStartField label={t(label)} error={shown(f)}>
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={styles.input}
          list="sphere-quick-sections"
          value={input[f]}
          placeholder={placeholder}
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
            {t('template.sphere.hint')}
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
          {lengthInput('insideDiameter', 'template.sphere.insideDiameter')}
          {lengthInput('thickness', 'template.sphere.thickness')}
          <QuickStartField
            label={t('template.sphere.columnCount')}
            title={t('template.sphere.columnCountHint')}
            error={shown('columnCount')}
          >
            {({ inputId, errorId }) => (
              <input
                id={inputId}
                name="columnCount"
                className={`${styles.input} ${styles.num}`}
                inputMode="numeric"
                value={texts.columnCount}
                aria-invalid={shown('columnCount') ? true : undefined}
                aria-describedby={errorId}
                onChange={(e) => setCount(e.target.value)}
              />
            )}
          </QuickStartField>
          <SectionList id="sphere-quick-sections" />
          {textInput('columnSection', 'template.sphere.columnSection')}
          {lengthInput('equatorHeight', 'template.sphere.equatorHeight', 'template.sphere.equatorHeightHint')}
          {textInput(
            'bracingSection',
            'template.sphere.bracingSection',
            t('template.sphere.bracingPlaceholder'),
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
