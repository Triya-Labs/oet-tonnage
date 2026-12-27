// Silo / hopper quick-start form (PRD §11, ADR-0084) in the quick-start dialog's chrome: diameter, cylinder height,
// shell t, hopper cone (angle, outlet) or flat bottom, roof, support and clearance, the stored material (name, bulk
// density, fill) and the plate material. Lengths and the density parse and display through the kernel's units/ like
// the other forms; Enter creates, Esc cancels. Inputs only: the kernel weighs.
import { display, parse, unitLabel, type Quantity } from '@oet/tonnage-core';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t, type StringKey } from '../app/i18n';
import { unitVars } from '../app/unitText';
import { tf } from '../components/table/text';
import { nextTag } from '../store/defaults';
import { useEvaluationStore } from '../store/evaluation';
import { newId, selectDoc, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { specChoices } from '../library/available';
import { withMainMaterial } from './mainMaterial';
import { quickStartDefaultsFromEnv } from './quickstart';
import {
  SILO_BOTTOMS,
  SILO_ROOFS,
  SILO_SUPPORTS,
  defaultSiloQuickStart,
  siloHopperHeight,
  siloQuickStartEquipment,
  validateSiloQuickStart,
  type SiloQuickStartErrors,
  type SiloQuickStartField,
  type SiloQuickStartInput,
} from './siloQuickstart';
import styles from './QuickStartDialog.module.css';

/** Fields typed as text and parsed with units/ (lengths, thicknesses, the bulk density). */
const UNIT_FIELDS = {
  insideDiameter: 'length',
  cylinderHeight: 'length',
  shellThickness: 'thickness',
  outletDiameter: 'length',
  bottomThickness: 'thickness',
  roofThickness: 'thickness',
  clearance: 'length',
  bulkDensity: 'density',
} as const satisfies Partial<Record<SiloQuickStartField, Quantity>>;
type UnitField = keyof typeof UNIT_FIELDS;
const UNIT_FIELD_NAMES = Object.keys(UNIT_FIELDS) as UnitField[];
/** Plain numbers: degrees and percent. */
type PlainField = 'hopperAngleDeg' | 'fillPct';

function Field({
  label,
  unit,
  title,
  error,
  wide,
  span2,
  children,
}: {
  label: string;
  unit?: string;
  title?: string;
  error: string | undefined;
  wide?: boolean;
  span2?: boolean;
  children: (ids: { inputId: string; errorId: string | undefined }) => ReactNode;
}) {
  const inputId = useId();
  const errorId = useId();
  return (
    <div className={`${styles.field} ${wide ? styles.wide : ''} ${span2 ? styles.span2 : ''}`} title={title}>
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

export function SiloQuickStart({ kindSwitch }: { kindSwitch: ReactNode }) {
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
  const rounding = doc?.settings.rounding;
  const groups = doc ? [...doc.subCategories].sort((a, b) => a.order - b.order) : [];
  const subCategoryId =
    target?.subCategoryId ?? groups.find((g) => /silo|hopper/i.test(g.name))?.id ?? groups[0]?.id;

  const [input, setInput] = useState<SiloQuickStartInput>(() => ({
    ...defaultSiloQuickStart(nextTag(doc?.equipment.map((e) => e.tag) ?? [])),
    plateSpecId: doc?.settings.formDefaults.plate ?? '',
  }));
  const show = (v: number, q: Quantity) =>
    display(v, q, unitSystem, rounding ? { rounding } : {}).text.replace(/\s/g, '');
  const [texts, setTexts] = useState<Record<UnitField | PlainField, string>>(() => ({
    ...(Object.fromEntries(UNIT_FIELD_NAMES.map((f) => [f, show(input[f], UNIT_FIELDS[f])])) as Record<
      UnitField,
      string
    >),
    hopperAngleDeg: String(input.hopperAngleDeg),
    fillPct: String(input.fillPct),
  }));
  const [parseErrors, setParseErrors] = useState<Partial<Record<UnitField | PlainField, string>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<SiloQuickStartField>>(new Set());
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hintId = useId();

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input[name="tag"]')?.focus();
  }, []);

  const cone = input.bottom === 'cone';
  // Hopper fields do not apply to a flat bottom: their parse errors do not block it either.
  const activeParseErrors = Object.fromEntries(
    Object.entries(parseErrors).filter(([f]) => cone || (f !== 'hopperAngleDeg' && f !== 'outletDiameter')),
  );
  const errors: SiloQuickStartErrors = { ...validateSiloQuickStart(input, unitSystem), ...activeParseErrors };
  const hasErrors = Object.keys(errors).length > 0;
  const shown = (f: SiloQuickStartField) => (submitted || touched.has(f) ? errors[f] : undefined);
  const touch = (f: SiloQuickStartField) => setTouched((s) => (s.has(f) ? s : new Set([...s, f])));

  const setUnit = (f: UnitField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    const r = parse(text, UNIT_FIELDS[f], unitSystem);
    if (r.ok) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: r.value }));
    } else {
      setParseErrors((s) => ({ ...s, [f]: r.message }));
    }
  };
  const setPlain = (f: PlainField, text: string) => {
    setTexts((s) => ({ ...s, [f]: text }));
    touch(f);
    const n = Number(text.trim().replace(/[°%]$/, '').trim());
    if (text.trim() !== '' && Number.isFinite(n)) {
      setParseErrors(({ [f]: _drop, ...rest }) => rest);
      setInput((s) => ({ ...s, [f]: n }));
    } else {
      setParseErrors((s) => ({ ...s, [f]: t('quickstart.error.positive') }));
    }
  };

  const ready = envDefaults !== null && doc !== null && subCategoryId !== undefined;
  const create = () => {
    setSubmitted(true);
    if (hasErrors || !ready) return;
    const eq = siloQuickStartEquipment(input, {
      newId,
      subCategoryId,
      projectPlateSpecId: doc.settings.formDefaults.plate,
      partVersion: envDefaults.partVersion,
    });
    insert(withMainMaterial(eq, specChoices(env, doc.scoped), doc.settings.formDefaults));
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
        'input:not([tabindex="-1"]):not(:disabled), select:not(:disabled), button:not(:disabled)',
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

  const unitInput = (f: UnitField, label: StringKey, title?: StringKey, disabled = false) => (
    <Field
      label={t(label)}
      unit={unitLabel(UNIT_FIELDS[f], unitSystem)}
      error={disabled ? undefined : shown(f)}
      {...(title && { title: t(title, unitVars(unitSystem)) })}
    >
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={`${styles.input} ${styles.num}`}
          inputMode="decimal"
          value={texts[f]}
          disabled={disabled}
          aria-invalid={!disabled && shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => setUnit(f, e.target.value)}
        />
      )}
    </Field>
  );
  const plainInput = (f: PlainField, label: StringKey, unit: string, title: StringKey, disabled = false) => (
    <Field
      label={t(label)}
      unit={unit}
      title={t(title, unitVars(unitSystem))}
      error={disabled ? undefined : shown(f)}
    >
      {({ inputId, errorId }) => (
        <input
          id={inputId}
          name={f}
          className={`${styles.input} ${styles.num}`}
          inputMode="decimal"
          value={texts[f]}
          disabled={disabled}
          aria-invalid={!disabled && shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => setPlain(f, e.target.value)}
        />
      )}
    </Field>
  );
  const select = <K extends 'bottom' | 'roof' | 'support'>(
    f: K,
    label: StringKey,
    values: readonly SiloQuickStartInput[K][],
  ) => (
    <Field label={t(label)} error={shown(f)}>
      {({ inputId, errorId }) => (
        <select
          id={inputId}
          name={f}
          className={styles.input}
          value={input[f]}
          aria-invalid={shown(f) ? true : undefined}
          aria-describedby={errorId}
          onChange={(e) => {
            touch(f);
            setInput((s) => ({ ...s, [f]: e.target.value as SiloQuickStartInput[K] }));
          }}
        >
          {values.map((v) => (
            <option key={v} value={v}>
              {t(`template.silo.${f}.${v}`)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );

  const specs = envDefaults?.plateSpecs ?? [];
  const projectPlate = doc?.settings.formDefaults.plate;
  const projectPlateName = specs.find((s) => s.id === projectPlate)?.name ?? projectPlate;
  const hopper = Number.isFinite(siloHopperHeight(input)) ? siloHopperHeight(input) : 0;
  const level = ((hopper + input.cylinderHeight) * input.fillPct) / 100;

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
            {t('template.silo.hint')}
          </p>
          {kindSwitch}
        </div>
        <form
          className={`${styles.grid} ${styles.grid3}`}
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
          <Field
            label={t('quickstart.material')}
            title={t('quickstart.materialTitle')}
            error={undefined}
            span2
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
          </Field>
          {unitInput('insideDiameter', 'template.silo.insideDiameter')}
          {unitInput('cylinderHeight', 'template.silo.cylinderHeight', 'template.silo.cylinderHeightTitle')}
          {unitInput('shellThickness', 'template.silo.shellThickness')}
          {select('bottom', 'template.silo.bottom', SILO_BOTTOMS)}
          {plainInput(
            'hopperAngleDeg',
            'template.silo.hopperAngle',
            '°',
            'template.silo.hopperAngleTitle',
            !cone,
          )}
          {unitInput('outletDiameter', 'template.silo.outletDiameter', undefined, !cone)}
          {unitInput('bottomThickness', 'template.silo.bottomThickness')}
          {select('roof', 'template.silo.roof', SILO_ROOFS)}
          {unitInput('roofThickness', 'template.silo.roofThickness')}
          {select('support', 'template.silo.support', SILO_SUPPORTS)}
          {unitInput('clearance', 'template.silo.clearance', 'template.silo.clearanceTitle')}
          <Field label={t('template.silo.materialName')} error={undefined}>
            {({ inputId }) => (
              <input
                id={inputId}
                name="materialName"
                className={styles.input}
                value={input.materialName}
                placeholder={t('template.silo.materialNamePlaceholder')}
                onChange={(e) => setInput((s) => ({ ...s, materialName: e.target.value }))}
              />
            )}
          </Field>
          {unitInput('bulkDensity', 'template.silo.bulkDensity')}
          {plainInput('fillPct', 'template.silo.fill', '%', 'template.silo.fillTitle')}
          <p className={`${styles.hint} ${styles.wide}`} data-testid="silo-summary">
            {tf('template.silo.summary', {
              hopper: show(hopper, 'length'),
              level: show(level, 'length'),
              unit: unitLabel('length', unitSystem),
            })}
          </p>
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
