// Exchanger and kettle reboiler quick-start forms (PRD §8.1, §9, §11, ADR-0058, ADR-0064): TEMA letters, shell
// and tube basics in the quick-start dialog's chrome; the kettle form fixes the shell at K and asks for the kettle
// ID, the shell length and the liquid level instead of the tube wall and passes. Lengths parse and display through
// the kernel's units/ like the vessel form; Enter creates, Esc cancels.
import { display, parse, unitLabel, type RoundingTable, type UnitSystem } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../app/i18n';
import { nextTag } from '../store/defaults';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useEvaluationStore } from '../store/evaluation';
import { useUiStore } from '../store/ui';
import {
  defaultExchangerQuickStart,
  defaultKettleQuickStart,
  exchangerQuickStartEquipment,
  kettleQuickStartEquipment,
  validateExchangerQuickStart,
  validateKettleQuickStart,
  type KettleQuickStartErrors,
  type KettleQuickStartField,
  type KettleQuickStartInput,
} from './exchangerQuickstart';
import { fineRounding, temaOptions, type TemaPosition } from './exchanger';
import { quickStartDefaultsFromEnv } from './quickstart';
import styles from './QuickStartDialog.module.css';

const LENGTH_FIELDS = [
  'shellId',
  'shellThickness',
  'tubeOd',
  'tubeWall',
  'tubeLength',
  'pitch',
  'kettleId',
  'shellLength',
  'liquidLevel',
] as const;
type LengthField = (typeof LENGTH_FIELDS)[number];
const quantityOf = (f: LengthField) => (f === 'shellThickness' || f === 'tubeWall' ? 'thickness' : 'length');
// Tube dimensions show to 0.01 mm so 19.05 reads as entered (ADR-0058).
const FINE: readonly LengthField[] = ['tubeOd', 'tubeWall', 'pitch'];
const show = (v: number, f: LengthField, units: UnitSystem, rounding: RoundingTable | undefined) =>
  display(v, quantityOf(f), units, FINE.includes(f) ? { rounding: fineRounding(rounding) } : {}).text.replace(
    /\s/g,
    '',
  );

function Field({
  label,
  unit,
  error,
  wide,
  children,
}: {
  label: string;
  unit?: string;
  error: string | undefined;
  wide?: boolean;
  children: (ids: { inputId: string; errorId: string | undefined }) => ReactNode;
}) {
  const inputId = useId();
  const errorId = useId();
  return (
    <div className={`${styles.field} ${wide ? styles.wide : ''}`}>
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

export type ExchangerTemplate = 'exchanger' | 'kettle';

export function ExchangerQuickStart({
  kindSwitch,
  template = 'exchanger',
}: {
  kindSwitch: ReactNode;
  template?: ExchangerTemplate;
}) {
  const kettle = template === 'kettle';
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const env = useEvaluationStore((s) => s.env);
  const envDefaults = useMemo(
    () => (env ? quickStartDefaultsFromEnv(env, doc?.scoped) : null),
    [env, doc?.scoped],
  );
  const unitSystem = doc?.unitSystem ?? 'metric';
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId =
    target?.subCategoryId ?? groups.find((g) => /exchanger/i.test(g.name))?.id ?? groups[0]?.id;

  // One state for both forms: the exchanger form ignores the kettle fields.
  const [input, setInput] = useState<KettleQuickStartInput>(() => {
    const tag = nextTag(doc?.equipment.map((e) => e.tag) ?? []);
    return kettle
      ? defaultKettleQuickStart(tag)
      : { ...defaultKettleQuickStart(tag), ...defaultExchangerQuickStart(tag) };
  });
  const [texts, setTexts] = useState<Record<LengthField, string>>(
    () =>
      Object.fromEntries(
        LENGTH_FIELDS.map((f) => [f, show(input[f], f, unitSystem, doc?.settings.rounding)]),
      ) as Record<LengthField, string>,
  );
  const [passesText, setPassesText] = useState(String(input.passes));
  const [parseErrors, setParseErrors] = useState<Partial<Record<LengthField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<KettleQuickStartField>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, []);

  const errors: KettleQuickStartErrors = {
    ...(kettle ? validateKettleQuickStart(input) : validateExchangerQuickStart(input)),
    ...parseErrors,
  };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: KettleQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: KettleQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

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
  const setPasses = (text: string) => {
    setPassesText(text);
    touch('passes');
    const n = Number(text.trim());
    setInput((s) => ({ ...s, passes: text.trim() === '' ? 0 : n }));
  };

  const ready = envDefaults !== null && doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    const ctx = { newId, subCategoryId, partVersion: envDefaults.partVersion };
    insert(kettle ? kettleQuickStartEquipment(input, ctx) : exchangerQuickStartEquipment(input, ctx));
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

  const lengthInput = (f: LengthField, label: string) => (
    <Field label={label} unit={unitLabel(quantityOf(f), unitSystem)} error={shown(f)}>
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
  const letterSelect = (pos: TemaPosition) => (
    <Field label={t(`quickstart.exchanger.${pos}`)} error={pos === 'shell' ? shown('shell') : undefined}>
      {({ inputId }) => (
        <select
          id={inputId}
          name={pos}
          className={styles.input}
          value={input[pos]}
          onChange={(e) => {
            touch(pos);
            setInput((s) => ({ ...s, [pos]: e.target.value }));
          }}
        >
          {temaOptions(pos).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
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
            {t(kettle ? 'quickstart.kettle.hint' : 'quickstart.exchanger.hint')}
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
          {kettle ? (
            <>
              {letterSelect('front')}
              {letterSelect('rear')}
              {lengthInput('shellId', t('quickstart.kettle.shellId'))}
              {lengthInput('kettleId', t('quickstart.kettle.kettleId'))}
              {lengthInput('shellThickness', t('quickstart.exchanger.shellThickness'))}
              {lengthInput('shellLength', t('quickstart.kettle.shellLength'))}
              {lengthInput('tubeOd', t('quickstart.exchanger.tubeOd'))}
              {lengthInput('pitch', t('quickstart.exchanger.pitch'))}
              {lengthInput('tubeLength', t('quickstart.exchanger.tubeLength'))}
              {lengthInput('liquidLevel', t('quickstart.kettle.liquidLevel'))}
            </>
          ) : (
            <>
              {letterSelect('front')}
              {letterSelect('shell')}
              {letterSelect('rear')}
              {lengthInput('shellId', t('quickstart.exchanger.shellId'))}
              {lengthInput('shellThickness', t('quickstart.exchanger.shellThickness'))}
              {lengthInput('tubeOd', t('quickstart.exchanger.tubeOd'))}
              {lengthInput('tubeWall', t('quickstart.exchanger.tubeWall'))}
              {lengthInput('tubeLength', t('quickstart.exchanger.tubeLength'))}
              {lengthInput('pitch', t('quickstart.exchanger.pitch'))}
              <Field label={t('quickstart.exchanger.passes')} error={shown('passes')}>
                {({ inputId, errorId }) => (
                  <input
                    id={inputId}
                    name="passes"
                    className={`${styles.input} ${styles.num}`}
                    inputMode="numeric"
                    value={passesText}
                    aria-invalid={shown('passes') ? true : undefined}
                    aria-describedby={errorId}
                    onChange={(e) => setPasses(e.target.value)}
                  />
                )}
              </Field>
            </>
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
