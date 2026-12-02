// Tank quick-start form (PRD §8.1, §10, ADR-0077) in the quick-start dialog's chrome: diameter, shell height and
// course height (→ the courses), bottom and top course thickness, plate length, roof and the bottom and roof plate
// thicknesses. Lengths parse and display through the kernel's units/ like the other forms; Enter creates, Esc cancels.
import { display, parse, unitLabel } from '@oet/tonnage-core';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import { nextTag } from '../store/defaults';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  TANK_PLATE_LENGTHS,
  TANK_QUICKSTART_ROOF_TYPES,
  defaultTankQuickStart,
  tankQuickStartEquipment,
  validateTankQuickStart,
  type TankQuickStartErrors,
  type TankQuickStartField,
  type TankQuickStartInput,
} from './tankQuickstart';
import styles from './QuickStartDialog.module.css';

const LENGTH_FIELDS = [
  'insideDiameter',
  'shellHeight',
  'courseHeight',
  'bottomCourseThickness',
  'topCourseThickness',
  'roofThickness',
  'bottomThickness',
] as const;
type LengthField = (typeof LENGTH_FIELDS)[number];
const quantityOf = (f: LengthField) =>
  f === 'insideDiameter' || f === 'shellHeight' || f === 'courseHeight' ? 'length' : 'thickness';

function Field({
  label,
  unit,
  title,
  error,
  wide,
  children,
}: {
  label: string;
  unit?: string;
  title?: string;
  error: string | undefined;
  wide?: boolean;
  children: (ids: { inputId: string; errorId: string | undefined }) => ReactNode;
}) {
  const inputId = useId();
  const errorId = useId();
  return (
    <div className={`${styles.field} ${wide ? styles.wide : ''}`} title={title}>
      <label className={styles.label} htmlFor={inputId}>
        <span>{label}</span>
        {unit && <span className={styles.unit}>{unit}</span>}
      </label>
      {children({ inputId, errorId: error ? errorId : undefined })}
      {error && (
        <span id={errorId} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}

export function TankQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId =
    target?.subCategoryId ?? groups.find((g) => /tank/i.test(g.name))?.id ?? groups[0]?.id;

  const [input, setInput] = useState<TankQuickStartInput>(() =>
    defaultTankQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
  );
  const show = (v: number, f: LengthField) =>
    display(
      v,
      quantityOf(f),
      unitSystem,
      doc?.settings.rounding ? { rounding: doc.settings.rounding } : {},
    ).text.replace(/\s/g, '');
  const [texts, setTexts] = useState<Record<LengthField, string>>(
    () => Object.fromEntries(LENGTH_FIELDS.map((f) => [f, show(input[f], f)])) as Record<LengthField, string>,
  );
  const [parseErrors, setParseErrors] = useState<Partial<Record<LengthField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<TankQuickStartField>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, []);

  const errors: TankQuickStartErrors = { ...validateTankQuickStart(input, unitSystem), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: TankQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: TankQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  const setLength = (f: LengthField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    const r = parse(text, quantityOf(f), unitSystem);
    if (r.ok) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: r.value }));
    } else {
      setParseErrors((s) => ({ ...s, [f]: r.message }));
    }
  };

  const ready = doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    insert(tankQuickStartEquipment(input, { newId, subCategoryId }));
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [
      ...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'input:not([tabindex="-1"]), select, button:not(:disabled)',
      ) ?? []),
    ].filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const lengthInput = (f: LengthField, label: StringKey, title?: StringKey) => (
    <Field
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
    </Field>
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
            {t('quickstart.tank.hint')}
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
          <Field label={t('quickstart.tag')} error={shown('tag')} wide>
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
          </Field>
          {lengthInput('insideDiameter', 'quickstart.tank.insideDiameter')}
          {lengthInput('shellHeight', 'quickstart.tank.shellHeight')}
          {lengthInput('courseHeight', 'quickstart.tank.courseHeight', 'quickstart.tank.courseHeightHint')}
          <Field
            label={t('quickstart.tank.plateLength')}
            unit={unitLabel('length', unitSystem)}
            error={shown('plateLength')}
          >
            {({ inputId }) => (
              <select
                id={inputId}
                name="plateLength"
                className={styles.input}
                value={input.plateLength}
                onChange={(e) => {
                  touch('plateLength');
                  setInput((s) => ({ ...s, plateLength: Number(e.target.value) as typeof s.plateLength }));
                }}
              >
                {TANK_PLATE_LENGTHS.map((n) => (
                  <option key={n} value={n}>
                    {display(n, 'length', unitSystem).text}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {lengthInput('bottomCourseThickness', 'quickstart.tank.bottomCourse')}
          {lengthInput('topCourseThickness', 'quickstart.tank.topCourse')}
          <Field label={t('quickstart.tank.roofType')} error={shown('roofType')}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="roofType"
                className={styles.input}
                value={input.roofType}
                onChange={(e) => {
                  touch('roofType');
                  setInput((s) => ({ ...s, roofType: e.target.value as typeof s.roofType }));
                }}
              >
                {TANK_QUICKSTART_ROOF_TYPES.map((r) => (
                  <option key={r} value={r}>
                    {t(`tank.roof.${r}` as StringKey)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {lengthInput('roofThickness', 'quickstart.tank.roofThickness')}
          {lengthInput('bottomThickness', 'quickstart.tank.bottomThickness')}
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
