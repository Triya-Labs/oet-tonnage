// Quick-start dialog (PRD §8.1, UI-DESIGN §4, ADR-0032): one compact datasheet form, ≤10 fields, that creates
// a complete vessel (element stack, support, insulation). Lengths parse and display through the kernel's
// units/, so "6 ft" or "72 in" work in a metric project. Esc cancels; Enter creates.
import { display, parse, unitLabel, type HeadType, type UnitSystem } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';
import { nextTag } from '../store/defaults';
import { useEvaluationStore } from '../store/evaluation';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import {
  QUICKSTART_HEAD_TYPES,
  SUPPORTS_BY_ORIENTATION,
  defaultQuickStart,
  quickStartDefaultsFromEnv,
  quickStartEquipment,
  validateQuickStart,
  type Orientation,
  type QuickStartErrors,
  type QuickStartField,
  type QuickStartInput,
  type QuickStartSupport,
} from './quickstart';
import { ExchangerQuickStart } from './ExchangerQuickStart';
import { TankQuickStart } from './TankQuickStart';
import { QuickStartKindSwitch, type QuickStartKind } from './QuickStartKind';
import styles from './QuickStartDialog.module.css';

const LENGTH_FIELDS = [
  'insideDiameter',
  'shellThickness',
  'tlToTl',
  'headThickness',
  'insulationThickness',
] as const;
type LengthField = (typeof LENGTH_FIELDS)[number];

const quantityOf = (f: LengthField) =>
  f === 'shellThickness' || f === 'headThickness' || f === 'insulationThickness' ? 'thickness' : 'length';

function show(v: number, f: LengthField, unitSystem: UnitSystem): string {
  return display(v, quantityOf(f), unitSystem).text.replace(/\s/g, '');
}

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

/**
 * The quick-start dialog: a vessel, exchanger, kettle reboiler or tank form (opened on the exchanger form for a group
 * named like exchangers, on the kettle form for one named like kettles or reboilers, on the tank form for tanks).
 */
export function QuickStartDialog() {
  const target = useUiStore((s) => s.quickStart);
  const doc = useProjectStore(selectDoc);
  const group = doc?.subCategories.find((g) => g.id === (target?.subCategoryId ?? ''))?.name ?? '';
  const [kind, setKind] = useState<QuickStartKind>(
    /kettle|reboiler/i.test(group)
      ? 'kettle'
      : /exchanger/i.test(group)
        ? 'exchanger'
        : /tank/i.test(group)
          ? 'tank'
          : 'vessel',
  );
  const kindSwitch = <QuickStartKindSwitch kind={kind} onChange={setKind} />;
  // `key`: switching between the exchanger and kettle forms starts the new form from its own defaults.
  return kind === 'vessel' ? (
    <VesselQuickStart kindSwitch={kindSwitch} />
  ) : kind === 'tank' ? (
    <TankQuickStart kindSwitch={kindSwitch} />
  ) : (
    <ExchangerQuickStart key={kind} kindSwitch={kindSwitch} template={kind} />
  );
}

function VesselQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const addBlank = useProjectStore((s) => s.addEquipment);
  const env = useEvaluationStore((s) => s.env);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const envDefaults = useMemo(() => (env ? quickStartDefaultsFromEnv(env) : null), [env]);

  const groups = useMemo(() => (doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : []), [doc]);
  const subCategoryId = target?.subCategoryId ?? groups[0]?.id;
  // A "Columns"-like group suggests a vertical vessel; anything else starts vertical too, but a group whose
  // name says "drum" or "horizontal" starts horizontal. The user switches with one click either way.
  const groupName = groups.find((g) => g.id === subCategoryId)?.name.toLowerCase() ?? '';
  const initialOrientation: Orientation = /drum|horizontal/.test(groupName) ? 'horizontal' : 'vertical';

  const [input, setInput] = useState<QuickStartInput>(() => ({
    ...defaultQuickStart(initialOrientation, nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
    plateSpecId: doc?.settings.formDefaults.plate ?? '',
  }));
  const [texts, setTexts] = useState<Record<LengthField, string>>(
    () =>
      Object.fromEntries(LENGTH_FIELDS.map((f) => [f, show(input[f], f, unitSystem)])) as Record<
        LengthField,
        string
      >,
  );
  const [parseErrors, setParseErrors] = useState<Partial<Record<LengthField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<QuickStartField>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, []);

  const errors: QuickStartErrors = { ...validateQuickStart(input), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  // Errors show once the field was edited, or after a Create attempt.
  const shown = (f: QuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: QuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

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
  const setOrientation = (orientation: Orientation) =>
    setInput((s) => ({
      ...s,
      orientation,
      support: SUPPORTS_BY_ORIENTATION[orientation].includes(s.support)
        ? s.support
        : SUPPORTS_BY_ORIENTATION[orientation][0]!,
    }));

  const ready = envDefaults !== null && doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    const eq = quickStartEquipment(input, {
      newId,
      subCategoryId,
      projectPlateSpecId: doc.settings.formDefaults.plate,
      partVersion: envDefaults.partVersion,
      insulation: envDefaults.insulation,
    });
    insert(eq);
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

  const lengthUnit = unitLabel('length', unitSystem);
  const thicknessUnit = unitLabel('thickness', unitSystem);
  const lengthInput = (f: LengthField, label: StringKey, title?: StringKey) => (
    <Field
      label={t(label)}
      unit={quantityOf(f) === 'length' ? lengthUnit : thicknessUnit}
      {...(title && { title: t(title) })}
      error={shown(f)}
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

  const specs = envDefaults?.plateSpecs ?? [];
  const projectPlate = doc?.settings.formDefaults.plate;
  const projectPlateName = specs.find((s) => s.id === projectPlate)?.name ?? projectPlate;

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
            {t('quickstart.hint')}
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
          <Field label={t('quickstart.tag')} error={shown('tag')}>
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
          <div className={styles.field} role="radiogroup" aria-label={t('quickstart.orientation')}>
            <span className={styles.label}>{t('quickstart.orientation')}</span>
            <div className={styles.segmented}>
              {(['vertical', 'horizontal'] as const).map((o) => (
                <label key={o}>
                  <input
                    type="radio"
                    name="orientation"
                    value={o}
                    checked={input.orientation === o}
                    onChange={() => setOrientation(o)}
                  />
                  {t(`quickstart.${o}`)}
                </label>
              ))}
            </div>
          </div>
          {lengthInput('insideDiameter', 'quickstart.insideDiameter')}
          {lengthInput('tlToTl', 'quickstart.tlToTl', 'quickstart.tlToTlTitle')}
          {lengthInput('shellThickness', 'quickstart.shellThickness', 'quickstart.thicknessTitle')}
          <Field label={t('quickstart.headType')} error={undefined}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="headType"
                className={styles.input}
                value={input.headType}
                onChange={(e) => setInput((s) => ({ ...s, headType: e.target.value as HeadType }))}
              >
                {QUICKSTART_HEAD_TYPES.map((h) => (
                  <option key={h} value={h}>
                    {t(`head.${h}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {lengthInput('headThickness', 'quickstart.headThickness', 'quickstart.thicknessTitle')}
          <Field label={t('quickstart.material')} error={undefined}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="plateSpecId"
                className={styles.input}
                value={input.plateSpecId}
                onChange={(e) => setInput((s) => ({ ...s, plateSpecId: e.target.value }))}
              >
                {projectPlate !== undefined && (
                  <option value={projectPlate}>
                    {tf('quickstart.materialDefault', { name: projectPlateName ?? '' })}
                  </option>
                )}
                {specs
                  .filter((s) => s.id !== projectPlate)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
          <Field label={t('quickstart.support')} error={shown('support')}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="support"
                className={styles.input}
                value={input.support}
                onChange={(e) => setInput((s) => ({ ...s, support: e.target.value as QuickStartSupport }))}
              >
                {SUPPORTS_BY_ORIENTATION[input.orientation].map((sup) => (
                  <option key={sup} value={sup}>
                    {t(`quickstart.support.${sup}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {lengthInput('insulationThickness', 'quickstart.insulation', 'quickstart.insulationTitle')}
          <div className={`${styles.actions} ${styles.wide}`}>
            <button
              type="button"
              className={styles.link}
              title={t('quickstart.blankTitle')}
              onClick={() => {
                addBlank(subCategoryId);
                close();
              }}
            >
              {t('quickstart.blank')}
            </button>
            <span className={styles.spacer} />
            {!ready && <span className={styles.hint}>{t('quickstart.waiting')}</span>}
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
