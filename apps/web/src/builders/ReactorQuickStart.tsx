// Jacketed reactor quick-start form (PRD §11, ADR-0086): the vessel's stack and support, the jacket round the bottom
// head, the agitator nozzle size and the agitator and drive masses, in the quick-start dialog's chrome. Lengths and
// masses parse and display through the kernel's units/ like the other forms; Enter creates, Esc cancels.
import { display, parse, unitLabel, type HeadType, type Quantity } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import { tf } from '../components/table/text';
import { nextTag } from '../store/defaults';
import { useEvaluationStore } from '../store/evaluation';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { QUICKSTART_HEAD_TYPES, quickStartDefaultsFromEnv } from './quickstart';
import {
  REACTOR_AGITATOR_NPS,
  REACTOR_JACKETS,
  REACTOR_SUPPORTS,
  defaultReactorQuickStart,
  reactorQuickStartEquipment,
  validateReactorQuickStart,
  type ReactorJacket,
  type ReactorQuickStartField,
  type ReactorQuickStartInput,
  type ReactorSupport,
} from './reactorQuickstart';
import { specChoices } from '../library/available';
import { withMainMaterial } from './mainMaterial';
import { QuickStartField } from './QuickStartField';
import { useQuickStartDialogKeys } from './useQuickStartDialogKeys';
import styles from './QuickStartDialog.module.css';

const NUMBER_FIELDS = {
  insideDiameter: 'length',
  tlToTl: 'length',
  shellThickness: 'thickness',
  headThickness: 'thickness',
  jacketHeight: 'length',
  jacketGap: 'thickness',
  jacketThickness: 'thickness',
  jacketKgPerM2: 'arealMass',
  agitatorKg: 'itemMass',
  driveKg: 'itemMass',
} as const satisfies Partial<Record<ReactorQuickStartField, Quantity>>;
type NumberField = keyof typeof NUMBER_FIELDS;

const SUPPORT_LABEL: Readonly<Record<ReactorSupport, StringKey>> = {
  lugs: 'quickstart.support.lugs',
  legs: 'quickstart.support.legs',
  skirt: 'quickstart.support.skirt',
  none: 'quickstart.support.none',
};
const JACKET_LABEL: Readonly<Record<ReactorJacket, StringKey>> = {
  conventional: 'template.reactor.jacket.kind.conventional',
  dimple: 'template.reactor.jacket.kind.dimple',
  limpet: 'template.reactor.jacket.kind.limpet',
  none: 'template.reactor.jacket.kind.none',
};

export function ReactorQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
  const target = useUiStore((s) => s.quickStart);
  const close = useUiStore((s) => s.closeQuickStart);
  const doc = useProjectStore(selectDoc);
  const insert = useProjectStore((s) => s.insertEquipment);
  const env = useEvaluationStore((s) => s.env);
  const unitSystem = doc?.unitSystem ?? 'metric';
  const envDefaults = useMemo(
    () => (env ? quickStartDefaultsFromEnv(env, doc?.scoped) : null),
    [env, doc?.scoped],
  );
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId = target?.subCategoryId ?? groups[0]?.id;

  const [input, setInput] = useState<ReactorQuickStartInput>(() => ({
    ...defaultReactorQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
    plateSpecId: doc?.settings.formDefaults.plate ?? '',
  }));
  const show = (f: NumberField, v: number) =>
    (f === 'jacketKgPerM2' || f === 'agitatorKg' || f === 'driveKg') && v === 0
      ? ''
      : display(v, NUMBER_FIELDS[f], unitSystem).text.replace(/\s/g, '');
  const [texts, setTexts] = useState<Record<NumberField, string>>(
    () =>
      Object.fromEntries(
        (Object.keys(NUMBER_FIELDS) as NumberField[]).map((f) => [f, show(f, input[f])]),
      ) as Record<NumberField, string>,
  );
  const [parseErrors, setParseErrors] = useState<Partial<Record<NumberField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<ReactorQuickStartField>>(new Set());
  const { dialogRef, onKeyDown } = useQuickStartDialogKeys(close);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, [dialogRef]);

  const errors = { ...validateReactorQuickStart(input, unitSystem), ...parseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: ReactorQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: ReactorQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  const setNumber = (f: NumberField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    // A blank mass or rate is 0 (agitator and drive: not known yet; a limpet kg/m² is then refused by validation, a
    // dimple's 0 means the preset.dimple sheet thickness).
    if (text.trim() === '' && (f === 'jacketKgPerM2' || f === 'agitatorKg' || f === 'driveKg')) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: 0 }));
      return;
    }
    const r = parse(text, NUMBER_FIELDS[f], unitSystem);
    if (r.ok) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: r.value }));
    } else {
      setParseErrors((s) => ({ ...s, [f]: r.message }));
    }
  };

  const ready = envDefaults !== null && doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    const eq = reactorQuickStartEquipment(input, {
      newId,
      subCategoryId,
      projectPlateSpecId: doc.settings.formDefaults.plate,
      partVersion: envDefaults.partVersion,
      insulation: undefined,
    });
    insert(withMainMaterial(eq, specChoices(env, doc.scoped), doc.settings.formDefaults));
    close();
  };

  const numberInput = (f: NumberField, label: StringKey, title?: StringKey, placeholder?: StringKey) => (
    <QuickStartField
      label={t(label)}
      unit={unitLabel(NUMBER_FIELDS[f], unitSystem)}
      {...(title && { title: t(title, unitVars(unitSystem)) })}
      error={shown(f)}
    >
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={`${styles.input} ${styles.num}`}
          inputMode="decimal"
          value={texts[f]}
          {...(placeholder && { placeholder: t(placeholder) })}
          aria-invalid={shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => setNumber(f, e.target.value)}
        />
      )}
    </QuickStartField>
  );

  const specs = envDefaults?.plateSpecs ?? [];
  const projectPlate = doc?.settings.formDefaults.plate;
  const projectPlateName = specs.find((s) => s.id === projectPlate)?.name ?? projectPlate;
  const jacketed = input.jacket !== 'none';
  const conventional = input.jacket === 'conventional';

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
            {t('template.reactor.hint')}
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
          <QuickStartField
            label={t('quickstart.material')}
            title={t('quickstart.materialTitle')}
            error={undefined}
          >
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
          </QuickStartField>
          {numberInput('insideDiameter', 'quickstart.insideDiameter')}
          {numberInput('tlToTl', 'quickstart.tlToTl', 'quickstart.tlToTlTitle')}
          {numberInput('shellThickness', 'quickstart.shellThickness', 'quickstart.thicknessTitle')}
          <QuickStartField label={t('quickstart.headType')} error={shown('headType')}>
            {({ inputId, errorId }) => (
              <select
                id={inputId}
                name="headType"
                className={styles.input}
                value={input.headType}
                aria-invalid={shown('headType') ? true : undefined}
                aria-describedby={errorId}
                onChange={(e) => {
                  touch('headType');
                  setInput((s) => ({ ...s, headType: e.target.value as HeadType }));
                }}
              >
                {QUICKSTART_HEAD_TYPES.map((h) => (
                  <option key={h} value={h}>
                    {t(`head.${h}`)}
                  </option>
                ))}
              </select>
            )}
          </QuickStartField>
          {numberInput('headThickness', 'quickstart.headThickness', 'quickstart.thicknessTitle')}
          <QuickStartField label={t('quickstart.support')} error={undefined}>
            {({ inputId }) => (
              <select
                id={inputId}
                name="support"
                className={styles.input}
                value={input.support}
                onChange={(e) => setInput((s) => ({ ...s, support: e.target.value as ReactorSupport }))}
              >
                {REACTOR_SUPPORTS.map((sup) => (
                  <option key={sup} value={sup}>
                    {t(SUPPORT_LABEL[sup])}
                  </option>
                ))}
              </select>
            )}
          </QuickStartField>
          <QuickStartField
            label={t('template.reactor.jacket')}
            title={t('template.reactor.jacketTitle')}
            error={undefined}
          >
            {({ inputId }) => (
              <select
                id={inputId}
                name="jacket"
                className={styles.input}
                value={input.jacket}
                onChange={(e) => {
                  touch('headType');
                  setInput((s) => ({ ...s, jacket: e.target.value as ReactorJacket }));
                }}
              >
                {REACTOR_JACKETS.map((j) => (
                  <option key={j} value={j}>
                    {t(JACKET_LABEL[j])}
                  </option>
                ))}
              </select>
            )}
          </QuickStartField>
          {jacketed &&
            numberInput(
              'jacketHeight',
              'template.reactor.jacketHeight',
              'template.reactor.jacketHeightTitle',
            )}
          {jacketed &&
            numberInput(
              'jacketGap',
              conventional ? 'template.reactor.jacketGap' : 'template.reactor.jacketDepth',
              conventional ? 'template.reactor.jacketGapTitle' : 'template.reactor.jacketDepthTitle',
            )}
          {conventional &&
            numberInput('jacketThickness', 'template.reactor.jacketThickness', 'quickstart.thicknessTitle')}
          {jacketed &&
            !conventional &&
            numberInput(
              'jacketKgPerM2',
              'template.reactor.jacketKgPerM2',
              'template.reactor.jacketKgPerM2Title',
              'template.reactor.fromVendor',
            )}
          <QuickStartField
            label={t('template.reactor.agitatorNps')}
            title={t('template.reactor.agitatorNpsTitle')}
            error={undefined}
          >
            {({ inputId }) => (
              <select
                id={inputId}
                name="agitatorNps"
                className={styles.input}
                value={input.agitatorNps}
                onChange={(e) => setInput((s) => ({ ...s, agitatorNps: Number(e.target.value) }))}
              >
                {REACTOR_AGITATOR_NPS.map((n) => (
                  <option key={n} value={n}>
                    {`NPS ${n}`}
                  </option>
                ))}
              </select>
            )}
          </QuickStartField>
          {numberInput(
            'agitatorKg',
            'template.reactor.agitatorKg',
            'template.reactor.looseTitle',
            'template.reactor.fromVendor',
          )}
          {numberInput(
            'driveKg',
            'template.reactor.driveKg',
            'template.reactor.looseTitle',
            'template.reactor.fromVendor',
          )}
          <div className={`${styles.actions} ${styles.wide}`}>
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
