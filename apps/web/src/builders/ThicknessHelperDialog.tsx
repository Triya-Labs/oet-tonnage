// Quick-thickness helper dialog (PRD §15, ADR-0089): opened from the thickness cell of an Elements row. The
// calculation is the kernel's `quickThickness`; the dialog gathers the inputs, shows the result with its S basis and
// calculation line as they change, and on Apply writes thickness + "from helper" record into the element
// (`applyThicknessHelper`) in one undo step, optionally moving the equipment from Datasheet only to Preliminary.
import {
  applyThicknessHelper,
  display,
  quickThickness,
  stressSpecs,
  thicknessHelperGeometry,
  unitLabel,
  type Element,
  type Equipment,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { t, type StringKey } from '../app/i18n';
import { plainBasis } from '../app/plainBasis';
import { tf } from '../components/table/text';
import { Dialog } from '../package/Dialog';
import dialog from '../package/Dialog.module.css';
import { useEvaluationStore } from '../store/evaluation';
import { selectDoc, selectEquipment, useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { datasetResolverFor, specChoices } from '../library/available';
import {
  helperInput,
  initialForm,
  maturityHint,
  type HelperErrors,
  type HelperForm,
  type MillKind,
} from './thicknessHelper';
import styles from './ThicknessHelperDialog.module.css';

/** Form of the last Apply in this session: the next element starts from the same conditions. */
let lastForm: HelperForm | undefined;

function elementOf(equipment: Equipment | null, elementId: string): Element | undefined {
  const b = equipment?.body;
  return b && (b.kind === 'vessel' || b.kind === 'exchanger')
    ? b.elements.find((e) => e.id === elementId)
    : undefined;
}

export function ThicknessHelperDialog() {
  const target = useUiStore((s) => s.thicknessHelper);
  const close = useUiStore((s) => s.closeThicknessHelper);
  const doc = useProjectStore(selectDoc);
  const equipment = useProjectStore((s) =>
    target && selectEquipment(s)?.id === target.equipmentId ? selectEquipment(s) : null,
  );
  const element = target ? elementOf(equipment, target.elementId) : undefined;
  if (!target || !doc || !equipment || !element) return null;
  return (
    <Body
      key={`${target.equipmentId}:${target.elementId}`}
      doc={doc}
      equipment={equipment}
      element={element}
      onClose={close}
    />
  );
}

function Body({
  doc,
  equipment,
  element,
  onClose,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  element: Element;
  onClose: () => void;
}) {
  const env = useEvaluationStore((s) => s.env);
  const editEquipment = useProjectStore((s) => s.editEquipment);
  const setActiveTab = useProjectStore((s) => s.setActiveTab);
  const unitSystem = doc.unitSystem;
  const ids = {
    pressure: useId(),
    temp: useId(),
    joint: useId(),
    corrosion: useId(),
    mill: useId(),
    spec: useId(),
    stress: useId(),
    millPct: useId(),
  };

  const resolver = useMemo(
    () => datasetResolverFor(env, doc.scoped.datasetOverrides),
    [env, doc.scoped.datasetOverrides],
  );
  const specs = useMemo(() => stressSpecs(resolver), [resolver]);
  const materialName = useMemo(() => {
    const id =
      element.materialSpecId ?? equipment.formDefaultsOverride?.plate ?? doc.settings.formDefaults.plate;
    return specChoices(env, doc.scoped).find((s) => s.id === id)?.name;
  }, [
    env,
    doc.scoped,
    doc.settings.formDefaults.plate,
    element.materialSpecId,
    equipment.formDefaultsOverride?.plate,
  ]);

  const geometry = thicknessHelperGeometry(element);
  const [form, setForm] = useState<HelperForm>(() =>
    initialForm({ record: element.thicknessFromHelper, last: lastForm, specs, materialName }),
  );
  const [setPreliminary, setSetPreliminary] = useState(false);
  const set = (patch: Partial<HelperForm>) => setForm((f) => ({ ...f, ...patch }));

  const parsed = useMemo(
    () => (geometry.ok ? helperInput(form, geometry.geometry, doc.settings.plateSeriesMm, unitSystem) : null),
    [form, geometry, doc.settings.plateSeriesMm, unitSystem],
  );
  const errors: HelperErrors = parsed && !parsed.ok ? parsed.errors : {};
  // Errors show once the user has typed something in the field (a blank form is not an error list).
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (f: string) => setTouched((s) => (s.has(f) ? s : new Set(s).add(f)));
  const shown = (f: keyof HelperErrors) => (touched.has(f) ? errors[f] : undefined);

  const result = useMemo(
    () =>
      parsed && parsed.ok ? quickThickness(parsed.input, { datasets: resolver, sourceId: element.id }) : null,
    [parsed, resolver, element.id],
  );
  const record = result?.record;
  const fmt = (mm: number) =>
    `${display(mm, 'thickness', unitSystem).text} ${unitLabel('thickness', unitSystem)}`;
  const fmtLen = (mm: number) =>
    `${display(mm, 'length', unitSystem).text} ${unitLabel('length', unitSystem)}`;

  const apply = () => {
    if (!record) return;
    lastForm = form;
    editEquipment(
      equipment.id,
      (eq) => {
        const body = eq.body;
        if (body.kind !== 'vessel' && body.kind !== 'exchanger') return eq;
        const elements = body.elements.map((e) =>
          e.id === element.id ? applyThicknessHelper(e, record) : e,
        );
        return {
          ...eq,
          ...(setPreliminary && maturityHint(eq) ? { maturity: 'preliminary' as const } : {}),
          body: { ...body, elements },
        } as Equipment;
      },
      `helper:${element.id}`,
    );
    onClose();
  };

  const remove = () => {
    editEquipment(equipment.id, (eq) => {
      const body = eq.body;
      if (body.kind !== 'vessel' && body.kind !== 'exchanger') return eq;
      const elements = body.elements.map((e) => {
        if (e.id !== element.id) return e;
        const { thicknessFromHelper: _drop, ...rest } = e;
        return rest;
      });
      return { ...eq, body: { ...body, elements } } as Equipment;
    });
    onClose();
  };

  const typeName = t(`element.${element.type}` as StringKey);
  const blockers = result?.diagnostics.filter((d) => d.severity === 'error') ?? [];

  return (
    <Dialog
      title={t('helper.title')}
      onClose={onClose}
      testId="thickness-helper"
      size="wide"
      footer={
        <>
          {element.thicknessFromHelper && (
            <button type="button" className={dialog.secondary} onClick={remove}>
              {t('helper.remove')}
            </button>
          )}
          <span className={dialog.footerNote}>
            {record
              ? tf('helper.applyNote', { thickness: fmt(record.selectedThickness) })
              : t('helper.stale')}
          </span>
          <button type="button" className={dialog.secondary} onClick={onClose}>
            {t('helper.cancel')}
          </button>
          <button type="button" className={dialog.primary} disabled={!record} onClick={apply}>
            {t('helper.apply')}
          </button>
        </>
      }
    >
      <p className={styles.banner} role="note">
        {t('helper.banner')}
      </p>
      <dl className={dialog.summary}>
        <dt>{t('helper.element')}</dt>
        <dd>
          {tf('helper.elementValue', {
            type: typeName,
            basis: element.diameterBasis,
            diameter: fmtLen(element.diameter),
            thickness: fmt(element.thickness),
          })}
          {element.thicknessFromHelper && <span className={styles.flag}> · {t('helper.fromHelper')}</span>}
        </dd>
      </dl>

      <div className={styles.grid4}>
        <Field
          id={ids.pressure}
          label={t('helper.pressure')}
          unit={t('helper.pressureUnit')}
          error={shown('pressure')}
        >
          <input
            id={ids.pressure}
            className={styles.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={form.pressure}
            aria-invalid={shown('pressure') ? true : undefined}
            onChange={(e) => set({ pressure: e.target.value })}
            onBlur={() => touch('pressure')}
          />
        </Field>
        <Field id={ids.temp} label={t('helper.temp')} unit={t('helper.tempUnit')} error={shown('temp')}>
          <input
            id={ids.temp}
            className={styles.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={form.temp}
            aria-invalid={shown('temp') ? true : undefined}
            onChange={(e) => set({ temp: e.target.value })}
            onBlur={() => touch('temp')}
          />
        </Field>
        <Field id={ids.joint} label={t('helper.joint')} unit={t('helper.jointHint')} error={shown('joint')}>
          <input
            id={ids.joint}
            className={styles.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={form.joint}
            aria-invalid={shown('joint') ? true : undefined}
            onChange={(e) => set({ joint: e.target.value })}
            onBlur={() => touch('joint')}
          />
        </Field>
        <Field
          id={ids.corrosion}
          label={t('helper.corrosion')}
          unit={unitLabel('thickness', unitSystem)}
          error={shown('corrosion')}
        >
          <input
            id={ids.corrosion}
            className={styles.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={form.corrosion}
            aria-invalid={shown('corrosion') ? true : undefined}
            onChange={(e) => set({ corrosion: e.target.value })}
            onBlur={() => touch('corrosion')}
          />
        </Field>
      </div>

      <div className={styles.grid}>
        <fieldset className={dialog.fieldset}>
          <legend className={dialog.legend}>{t('helper.stress')}</legend>
          <div className={styles.segmented} role="radiogroup" aria-label={t('helper.stress')}>
            {(['table', 'typed'] as const).map((m) => (
              <label key={m}>
                <input
                  type="radio"
                  name={ids.stress}
                  checked={form.stressMode === m}
                  disabled={m === 'table' && specs.length === 0}
                  onChange={() => set({ stressMode: m })}
                />
                {t(m === 'table' ? 'helper.stressTable' : 'helper.stressTyped')}
              </label>
            ))}
          </div>
          {form.stressMode === 'table' ? (
            <div className={styles.inline}>
              <label className={dialog.field} htmlFor={ids.spec}>
                {t('helper.stressSpec')}
                <select
                  id={ids.spec}
                  className={styles.input}
                  value={form.spec}
                  onChange={(e) => {
                    set({ spec: e.target.value });
                    touch('stress');
                  }}
                >
                  <option value="">{t('helper.stressPick')}</option>
                  {specs.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={dialog.secondary}
                onClick={() => {
                  onClose();
                  setActiveTab('settings');
                }}
              >
                {t('helper.openTable')}
              </button>
            </div>
          ) : (
            <Field
              id={ids.stress + 't'}
              label={t('helper.stressTypedLabel')}
              unit={t('helper.stressTypedUnit')}
              error={shown('stress')}
            >
              <input
                id={ids.stress + 't'}
                className={styles.input}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.stressTyped}
                aria-invalid={shown('stress') ? true : undefined}
                onChange={(e) => set({ stressTyped: e.target.value })}
                onBlur={() => touch('stress')}
              />
            </Field>
          )}
          {form.stressMode === 'table' && shown('stress') && <p className={styles.error}>{errors.stress}</p>}
        </fieldset>
        <div className={styles.millCol}>
          <label className={dialog.field} htmlFor={ids.mill}>
            {t('helper.mill')}
            <select
              id={ids.mill}
              className={styles.input}
              value={form.millKind}
              onChange={(e) => set({ millKind: e.target.value as MillKind })}
            >
              <option value="plate">{t('helper.mill.plate')}</option>
              <option value="pipe">{t('helper.mill.pipe')}</option>
              <option value="other">{t('helper.mill.other')}</option>
            </select>
          </label>
          {form.millKind === 'other' && (
            <Field id={ids.millPct} label={t('helper.millPct')} error={shown('mill')}>
              <input
                id={ids.millPct}
                className={styles.input}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.millPct}
                aria-invalid={shown('mill') ? true : undefined}
                onChange={(e) => set({ millPct: e.target.value })}
                onBlur={() => touch('mill')}
              />
            </Field>
          )}
        </div>
      </div>

      <section
        className={styles.result}
        aria-labelledby={`${ids.stress}-result`}
        aria-live="polite"
        data-testid="helper-result"
      >
        <h3 id={`${ids.stress}-result`} className={styles.resultTitle}>
          {t('helper.result')}
        </h3>
        {!geometry.ok ? (
          <p className={styles.error}>{geometry.diagnostic.message}</p>
        ) : !record ? (
          <>
            <p className={dialog.hint}>{blockers.length === 0 ? t('helper.result.waiting') : null}</p>
            {blockers.length > 0 && <Diagnostics items={blockers} />}
          </>
        ) : (
          <>
            <dl className={styles.numbers}>
              <dt>{tf('helper.result.formula', { method: record.method })}</dt>
              <dd data-testid="helper-formula">
                {result?.formulaThicknessMm !== undefined ? fmt(result.formulaThicknessMm) : '—'}
              </dd>
              <dt>{t('helper.result.required')}</dt>
              <dd data-testid="helper-required">{fmt(record.requiredThickness)}</dd>
              <dt>{t('helper.result.selected')}</dt>
              <dd className={styles.selected} data-testid="helper-selected">
                {fmt(record.selectedThickness)}
              </dd>
              <dt>{t('helper.result.stress')}</dt>
              <dd data-testid="helper-stress">
                {(result?.stressBasis && plainBasis(result.stressBasis)) ??
                  `${record.allowableStressMPa} MPa`}
              </dd>
            </dl>
            {result && result.diagnostics.length > 0 && <Diagnostics items={result.diagnostics} />}
            <p className={dialog.hint}>{t('helper.calcLine')}</p>
            <pre className={styles.calc} data-testid="helper-calc-line">
              {plainBasis(record.calcLine)}
            </pre>
          </>
        )}
      </section>

      {maturityHint(equipment) && (
        <label className={dialog.choice}>
          <input
            type="checkbox"
            checked={setPreliminary}
            onChange={(e) => setSetPreliminary(e.target.checked)}
          />
          <span>
            {t('helper.maturity')}
            <span className={dialog.hint}> {t('helper.maturityHint')}</span>
          </span>
        </label>
      )}
    </Dialog>
  );
}

function Field({
  id,
  label,
  unit,
  error,
  children,
}: {
  id: string;
  label: string;
  unit?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={dialog.field}>
      <label htmlFor={id}>
        {label}
        {unit && <span className={styles.unit}> · {unit}</span>}
      </label>
      {children}
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function Diagnostics({ items }: { items: readonly { severity: string; message: string; code: string }[] }) {
  return (
    <ul className={dialog.diagnostics} data-testid="helper-diagnostics">
      {items.map((d) => (
        <li key={`${d.code}:${d.message}`} data-severity={d.severity}>
          {d.message}
        </li>
      ))}
    </ul>
  );
}
