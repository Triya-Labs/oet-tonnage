// Sphere columns and bracing panel on the Supports tab (ADR-0083): edits `VesselBody.sphere` field by field (one undo
// step per field) and shows the kernel's weight of each line and its `sphere.*` diagnostics. A blank optional length
// is taken from the geometry by the kernel (KERNEL §4.1); nothing is computed here.
import {
  display,
  parse,
  unitLabel,
  type Equipment,
  type EquipmentResult,
  type ProjectDoc,
  type SphereSupports,
} from '@oet/tonnage-core';
import { useId, useState } from 'react';
import { t, type StringKey } from '../app/i18n';
import { SectionList } from '../components/SectionList';
import { useProjectStore } from '../store/project';
import {
  defaultSphereSupports,
  setSphereField,
  sphereDiagnostics,
  sphereLines,
  type SphereSupportField,
} from './sphere';
import styles from './SphereSupportsPanel.module.css';

/** A text input with a local draft: valid values commit, an invalid draft shows its error until blur. */
function DraftInput({
  name,
  label,
  unit,
  value,
  placeholder,
  validate,
  commit,
  numeric,
  list,
}: {
  name: string;
  label: string;
  unit?: string;
  value: string;
  placeholder?: string;
  validate: (text: string) => string | undefined;
  commit: (text: string) => void;
  numeric?: boolean;
  /** Id of a `SectionList`. */
  list?: string;
}) {
  const [draft, setDraft] = useState(value);
  // Follow the store (undo/redo, another equipment): adjust state during render, not in an effect.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const error = validate(draft);
  const errorId = useId();
  return (
    <label className={styles.field}>
      <span className={styles.label}>
        {label}
        {unit && <span className={styles.unit}> {unit}</span>}
      </span>
      <input
        name={name}
        className={`${styles.input} ${numeric ? styles.num : ''}`}
        inputMode={numeric ? 'decimal' : 'text'}
        value={draft}
        placeholder={placeholder}
        list={list}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          if (validate(e.target.value) === undefined) commit(e.target.value);
        }}
        onBlur={() => setDraft(value)}
      />
      {error && (
        <span id={errorId} className={styles.error} role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function SphereSupportsPanel({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const edit = useProjectStore((s) => s.editEquipment);
  const body = equipment.body;
  if (body.kind !== 'vessel') return null;
  const units = doc.unitSystem;
  const rounding = doc.settings.rounding ? { rounding: doc.settings.rounding } : {};
  const id = equipment.id;
  const sphere = body.sphere;

  const setSphere = (next: SphereSupports | undefined, key: string) =>
    edit(
      id,
      (e) => {
        if (e.body.kind !== 'vessel') return e;
        const { sphere: _drop, ...rest } = e.body;
        return { ...e, body: next ? { ...rest, sphere: next } : rest };
      },
      `sphere:${id}:${key}`,
    );

  if (!sphere) {
    const seed = defaultSphereSupports(equipment);
    return (
      <section className={styles.root} aria-label={t('template.sphere.panel.title')}>
        <h3 className={styles.title}>{t('template.sphere.panel.title')}</h3>
        <p className={styles.intro}>{t('template.sphere.panel.none')}</p>
        <div>
          <button
            type="button"
            className={styles.button}
            disabled={!seed}
            onClick={() => seed && setSphere(seed, 'add')}
          >
            {t('template.sphere.panel.add')}
          </button>
        </div>
      </section>
    );
  }

  const len = (mm: number | undefined) =>
    mm === undefined ? '' : display(mm, 'length', units, rounding).text.replace(/\s/g, '');
  const lengthUnit = unitLabel('length', units);
  const validateLength = (optional: boolean) => (text: string) => {
    if (text.trim() === '') return optional ? undefined : t('quickstart.error.positive');
    const r = parse(text, 'length', units);
    if (!r.ok) return r.message;
    return r.value > 0 ? undefined : t('quickstart.error.positive');
  };
  const validateCount = (optional: boolean) => (text: string) => {
    if (text.trim() === '') return optional ? undefined : t('template.sphere.panel.count');
    const n = Number(text.trim());
    return Number.isInteger(n) && n >= 0 ? undefined : t('template.sphere.panel.count');
  };
  const set = (field: SphereSupportField, value: number | string | undefined) =>
    setSphere(setSphereField(sphere, field, value), field);
  const commitLength = (field: SphereSupportField) => (text: string) =>
    set(field, text.trim() === '' ? undefined : (parse(text, 'length', units) as { value: number }).value);
  const commitCount = (field: SphereSupportField) => (text: string) =>
    set(field, text.trim() === '' ? undefined : Number(text.trim()));

  const lines = sphereLines(id, result?.lines ?? []);
  const diagnostics = sphereDiagnostics(result?.diagnostics ?? []);
  const weight = (kg: number | undefined, label: StringKey) => (
    <span className={styles.weight}>
      <span className={styles.label}>{t(label)}</span>
      <span className="num" data-testid={`sphere-weight-${label.split('.').pop()}`}>
        {kg === undefined ? '—' : display(kg, 'itemMass', units).text}{' '}
        <span className={styles.unit}>{unitLabel('itemMass', units)}</span>
      </span>
    </span>
  );
  const fromGeometry = t('template.sphere.panel.fromGeometry');
  const bracing = sphere.bracing;

  return (
    <section className={styles.root} aria-label={t('template.sphere.panel.title')}>
      <h3 className={styles.title}>{t('template.sphere.panel.title')}</h3>
      <p className={styles.intro}>{t('template.sphere.panel.intro')}</p>
      <SectionList id="sphere-sections" />
      <div className={styles.grid}>
        <DraftInput
          name="sphere-equatorHeight"
          label={t('template.sphere.panel.equatorHeight')}
          unit={lengthUnit}
          numeric
          value={len(sphere.equatorHeight)}
          validate={validateLength(false)}
          commit={commitLength('equatorHeight')}
        />
        <DraftInput
          name="sphere-columnCount"
          label={t('template.sphere.panel.columnCount')}
          numeric
          value={String(sphere.columns.count)}
          validate={validateCount(false)}
          commit={commitCount('columns.count')}
        />
        <DraftInput
          name="sphere-columnSection"
          list="sphere-sections"
          label={t('template.sphere.panel.columnSection')}
          value={sphere.columns.sectionId}
          validate={(text) => (text.trim() === '' ? t('template.sphere.error.section') : undefined)}
          commit={(text) => set('columns.sectionId', text)}
        />
        <DraftInput
          name="sphere-columnLength"
          label={t('template.sphere.panel.columnLength')}
          unit={lengthUnit}
          numeric
          placeholder={fromGeometry}
          value={len(sphere.columns.length)}
          validate={validateLength(true)}
          commit={commitLength('columns.length')}
        />
        {weight(lines.columns?.finishedKg, 'template.sphere.panel.columnsWeight')}
      </div>
      <div className={styles.grid}>
        <DraftInput
          name="sphere-bracingSection"
          list="sphere-sections"
          label={t('template.sphere.panel.bracingSection')}
          placeholder={t('template.sphere.bracingPlaceholder')}
          value={bracing?.sectionId ?? ''}
          validate={() => undefined}
          commit={(text) => set('bracing.sectionId', text)}
        />
        {bracing && (
          <>
            <DraftInput
              name="sphere-bracingBays"
              label={t('template.sphere.panel.bracingBays')}
              numeric
              placeholder={t('template.sphere.panel.allBays')}
              value={bracing.bays === undefined ? '' : String(bracing.bays)}
              validate={validateCount(true)}
              commit={commitCount('bracing.bays')}
            />
            <DraftInput
              name="sphere-bracingHeight"
              label={t('template.sphere.panel.bracingHeight')}
              unit={lengthUnit}
              numeric
              placeholder={fromGeometry}
              value={len(bracing.height)}
              validate={validateLength(true)}
              commit={commitLength('bracing.height')}
            />
            <DraftInput
              name="sphere-bracingLength"
              label={t('template.sphere.panel.bracingLength')}
              unit={lengthUnit}
              numeric
              placeholder={fromGeometry}
              value={len(bracing.length)}
              validate={validateLength(true)}
              commit={commitLength('bracing.length')}
            />
          </>
        )}
        {weight(lines.bracing?.finishedKg, 'template.sphere.panel.bracingWeight')}
      </div>
      {diagnostics.length > 0 && (
        <ul className={styles.diagnostics}>
          {diagnostics.map((d, i) => (
            <li key={`${d.code}:${i}`} data-severity={d.severity}>
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
