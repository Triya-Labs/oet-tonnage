// Lump weights tab (PRD §11, ADR-0081): the body of a Custom equipment — a lump weight per bucket, the description
// and the notes. Weights are what the vendor or datasheet states; the kernel adds the maturity allowance and totals
// them (the Total column is its answer, never computed here). Every edit is one store edit (one undo step per field).
import {
  BUCKETS,
  display,
  parse,
  unitLabel,
  type Bucket,
  type Equipment,
  type EquipmentResult,
  type ProjectDoc,
  type UnitSystem,
} from '@oet/tonnage-core';
import { useId, useState } from 'react';
import { t } from '../app/i18n';
import { useProjectStore } from '../store/project';
import { WEIGHT_KINDS } from '../workbench/weights';
import styles from './CustomTab.module.css';

/** Lumps show to 0.01 kg so a typed 12 500.5 reads as entered (the project's table governs every other mass). */
const FINE = { itemMass: { metric: 0.01, imperial: 0.01 } } as const;
const show = (kg: number | undefined, units: UnitSystem): string => {
  if (kg === undefined) return '';
  const text = display(kg, 'itemMass', units, { rounding: FINE }).text.replace(/\s/g, '');
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

/** A text input with a local draft: valid values commit, an invalid draft shows its error until blur. */
function DraftInput({
  label,
  unit,
  value,
  validate,
  commit,
  wide,
  name,
}: {
  label: string;
  unit?: string;
  value: string;
  /** An error message, or undefined when `text` can be committed. */
  validate: (text: string) => string | undefined;
  commit: (text: string) => void;
  wide?: boolean;
  name: string;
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
    <label className={`${styles.field} ${wide ? styles.wide : ''}`}>
      <span className={styles.label}>
        {label}
        {unit && <span className={styles.unit}> {unit}</span>}
      </span>
      <input
        name={name}
        className={styles.input}
        inputMode={unit ? 'decimal' : 'text'}
        value={draft}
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

export function CustomTab({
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
  if (body.kind !== 'custom') return <p className={styles.intro}>{t('template.custom.tab.notCustom')}</p>;
  const units = doc.unitSystem;
  const id = equipment.id;

  const setLump = (b: Bucket, text: string) =>
    edit(
      id,
      (e) => {
        if (e.body.kind !== 'custom') return e;
        const { [b]: _drop, ...rest } = e.body.lump;
        const kg =
          text.trim() === '' ? undefined : (parse(text, 'itemMass', units) as { value: number }).value;
        return { ...e, body: { ...e.body, lump: kg === undefined ? rest : { ...rest, [b]: kg } } };
      },
      `custom:${id}:${b}`,
    );
  const validateLump = (text: string): string | undefined => {
    if (text.trim() === '') return undefined;
    const r = parse(text, 'itemMass', units);
    if (!r.ok) return r.message;
    return r.value >= 0 ? undefined : t('quickstart.error.notNegative');
  };

  return (
    <div className={styles.root}>
      <p className={styles.intro}>{t('template.custom.tab.intro')}</p>
      <div className={styles.grid}>
        {BUCKETS.map((b) => {
          const total = result?.weights[b]?.total;
          return (
            <div key={b} className={styles.row}>
              <DraftInput
                name={`lump-${b}`}
                label={t(WEIGHT_KINDS.find((w) => w.id === b)!.label)}
                unit={unitLabel('itemMass', units)}
                value={show(body.lump[b], units)}
                validate={validateLump}
                commit={(text) => setLump(b, text)}
              />
              <span className={styles.total} data-testid={`custom-total-${b}`}>
                <span className={styles.label}>{t('template.custom.tab.total')}</span>
                <span className="num">
                  {total === undefined ? '—' : display(total, 'totalMass', units).text}{' '}
                  <span className={styles.unit}>{unitLabel('totalMass', units)}</span>
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <DraftInput
        name="description"
        label={t('template.custom.tab.description')}
        value={body.description ?? ''}
        wide
        validate={() => undefined}
        commit={(text) =>
          edit(
            id,
            (e) => {
              if (e.body.kind !== 'custom') return e;
              const { description: _drop, ...rest } = e.body;
              const description = text.trim();
              return { ...e, body: description === '' ? rest : { ...rest, description } };
            },
            `custom:${id}:description`,
          )
        }
      />
      <DraftInput
        name="notes"
        label={t('template.custom.tab.notes')}
        value={equipment.notes ?? ''}
        wide
        validate={() => undefined}
        commit={(text) =>
          edit(
            id,
            (e) => {
              const { notes: _drop, ...rest } = e;
              const notes = text.trim();
              return notes === '' ? rest : { ...rest, notes };
            },
            `custom:${id}:notes`,
          )
        }
      />
    </div>
  );
}
