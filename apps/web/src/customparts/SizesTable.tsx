// The sizes a formula can use: the vessel's, tapped to put them in the box being typed in, and the part's own named
// sizes, each changed in one place.
import type { PartInput } from '@oet/tonnage-core';
import { useState } from 'react';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { useSheet } from './context';
import {
  addSize,
  labelOf,
  missingSizes,
  numberText,
  ownSizes,
  problemOf,
  removeSize,
  renameSize,
  setSize,
  sizeNameProblem,
  unitOfInput,
  unitText,
  usersOf,
} from './sheet';
import { Choice, SizeBox } from './SizeBox';
import { fromTables } from './sizeTable';
import styles from './CustomPart.module.css';

const KINDS = ['mm', 'count', 'deg', 'kg', 'none'] as const satisfies readonly PartInput['unit'][];

export function SizesTable({ onInsert }: { onInsert: (label: string) => void }) {
  const sheet = useSheet();
  const { part, bindings, names, units, edit } = sheet;
  const [refused, setRefused] = useState<string>();
  const vessel = names.filter((n) => n.binding !== undefined && bindings[n.binding] !== undefined);
  const missing = missingSizes(part, bindings);
  const given = fromTables(part);
  const own = [...missing, ...ownSizes(part)];
  const chip = (label: string, value?: string) => (
    <button
      key={label}
      type="button"
      className={styles.chip}
      title={tf('customPart.insert', { name: label })}
      aria-label={value === undefined ? `${t('customPart.useSize')} ${label}` : undefined}
      // The box keeps its caret, so the name goes where the user was typing.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onInsert(label)}
    >
      {value === undefined ? (
        t('customPart.useSize')
      ) : (
        <>
          {label} <span className={styles.chipValue}>{value}</span>
        </>
      )}
    </button>
  );
  const shown = (v: number | undefined, unit: PartInput['unit']) =>
    v === undefined
      ? ''
      : `${numberText(v, unitOfInput({ unit }), units)} ${unitText(unitOfInput({ unit }), units)}`.trim();
  const worked = (name: string) => sheet.evaluation?.expansion.inputs.find((i) => i.name === name)?.value;

  return (
    <section className={styles.sizesPanel}>
      <div className={styles.chips} role="group" aria-label={t('customPart.vesselSizes')}>
        <span className={styles.groupLabel}>{t('customPart.vesselSizes')}</span>
        {vessel.length > 0 ? (
          vessel.map((v) =>
            chip(v.label, shown(v.binding && Math.round(bindings[v.binding]! * 10) / 10, 'mm')),
          )
        ) : (
          <span className={styles.typeName}>{t('customPart.noVessel')}</span>
        )}
      </div>
      <p className={styles.note}>{t('customPart.formulaHint')}</p>
      <div className={styles.ownHead}>
        <h3 className={styles.groupLabel}>{t('customPart.mySizes')}</h3>
        <button
          type="button"
          className={styles.link}
          onClick={() => {
            let n = own.length + 1;
            while (sizeNameProblem(part, tf('customPart.newSize', { n }))) n++;
            edit((p) =>
              addSize(p, tf('customPart.newSize', { n }), 'mm', units === 'metric' ? 100 : 101.6, bindings),
            );
          }}
        >
          {t('customPart.addSize')}
        </button>
      </div>
      {own.length === 0 ? (
        <p className={styles.note}>{t('customPart.mySizesHint')}</p>
      ) : (
        <ul className={styles.ownSizes}>
          {own.map((i) => {
            const label = labelOf(i);
            return (
              <li key={i.name} data-row={`size:${i.name}`}>
                {missing.includes(i) ? (
                  <span className={styles.typeName}>{label}</span>
                ) : (
                  <NameBox input={i} />
                )}
                {missing.includes(i) ? (
                  <span className={styles.typeName}>{t('customPart.notOnThis')}</span>
                ) : (
                  <Choice
                    label={t('customPart.sizeKind')}
                    hideLabel
                    value={i.unit}
                    options={KINDS.map((k) => ({ value: k, label: t(`customPart.sizeKind.${k}`) }))}
                    onChange={(unit) =>
                      edit((p) => ({
                        ...p,
                        inputs: p.inputs.map((x) =>
                          x.name === i.name ? { ...x, unit: unit as PartInput['unit'] } : x,
                        ),
                      }))
                    }
                  />
                )}
                {given.has(i.name) ? (
                  <span className={styles.fromTable}>
                    {shown(worked(i.name), i.unit)} <small>{t('customPart.fromTable')}</small>
                  </span>
                ) : (
                  <SizeBox
                    label={label}
                    hideLabel
                    unit={unitOfInput(i)}
                    negative
                    value={i.formula ?? i.default}
                    result={worked(i.name)}
                    commit={(v, k) => {
                      const why = problemOf(setSize(part, i.name, v, bindings));
                      if (why) return why;
                      edit((p) => setSize(p, i.name, v, bindings), k ?? `size:${i.name}`);
                    }}
                  />
                )}
                {chip(label)}
                {!missing.includes(i) && (
                  <button
                    type="button"
                    className={styles.icon}
                    aria-label={tf('customPart.removeSize', { name: label })}
                    onClick={() => {
                      const users = usersOf(part, i.name);
                      setRefused(
                        users.length > 0
                          ? tf('customPart.sizeInUse', { name: label, list: users.join(', ') })
                          : undefined,
                      );
                      if (users.length === 0) edit((p) => removeSize(p, i.name, bindings));
                    }}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {refused && (
        <p role="alert" className={styles.error}>
          {refused}
        </p>
      )}
    </section>
  );
}

/** The name of a size: a name the formulas can take, or it stays as it was. */
function NameBox({ input }: { input: PartInput }) {
  const { part, edit } = useSheet();
  const [draft, setDraft] = useState<string>();
  const why = draft === undefined ? undefined : sizeNameProblem(part, draft, input.name);
  return (
    <span className={styles.field}>
      <input
        className={styles.nameInput}
        aria-label={t('customPart.sizeName')}
        aria-invalid={why ? true : undefined}
        value={draft ?? labelOf(input)}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          if (!sizeNameProblem(part, text, input.name))
            edit((p) => renameSize(p, input.name, text), `rename:${input.name}`);
        }}
        onBlur={() => setDraft(undefined)}
      />
      {why && (
        <span role="alert" className={styles.error}>
          {t(why)}
        </span>
      )}
    </span>
  );
}
