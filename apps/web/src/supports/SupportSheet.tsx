// Support size sheet (M9 step 2, ADR-0122): under the Supports table, the chosen support as an engineer's detail:
// arrangement, scale drawing with letters, the size table (automatic or typed), the leg section list and the reason for
// the size. Every size and weight comes from the kernel's result; this only writes what is typed.
import {
  display,
  parse,
  unitLabel,
  type DatasetIndex,
  type EvaluatedLine,
  type Part,
  type PartInstance,
  type PartUseResult,
  type RoundingTable,
  type UnitSystem,
} from '@oet/tonnage-core';
import { useId, useMemo, useState } from 'react';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { SupportDrawing, type DrawingProps } from './SupportDrawing';
import {
  LEG_KINDS,
  legNow,
  likeForLike,
  pipeChoices,
  sectionChoices,
  withLeg,
  type SectionRegion,
} from './legs';
import {
  REPLACED_BY_SKIRT_BASE,
  inputStates,
  plainRows,
  sheetOf,
  sizeRows,
  typedCount,
  valuesOf,
  withInput,
  withoutTyped,
  type SizeRow,
} from './sheet';
import { whySentences } from './why';
import styles from './SupportSheet.module.css';

export interface SupportSheetProps {
  part: Part;
  instance: PartInstance;
  use: PartUseResult | undefined;
  lines: readonly EvaluatedLine[];
  units: UnitSystem;
  rounding?: RoundingTable | undefined;
  datasets: DatasetIndex | undefined;
  /** Place of this support in the table, when there is more than one. */
  place?: { n: number; total: number } | undefined;
  onChange: (next: PartInstance, key: string) => void;
  /** Opens the size table of this support in the data book. */
  onOpenTable?: ((tableId: string) => void) | undefined;
  /** Older skirt parts: replace the row by a Skirt base. */
  onReplace?: (() => void) | undefined;
}

const REGIONS: readonly SectionRegion[] = ['is', 'eu', 'us'];

export function SupportSheet(props: SupportSheetProps) {
  const { part, instance, use, units, datasets, onChange } = props;
  const [active, setActive] = useState<string>();
  const id = useId();
  const rounding = props.rounding ? { rounding: props.rounding } : {};
  const sheet = sheetOf(part.id);
  const states = inputStates(part, instance, use);
  const values = valuesOf(states);
  const rows = sheet ? sizeRows(sheet, states) : plainRows(part, states);
  const shown = new Set(rows.map((r) => r.def.input));
  const unknown = Object.keys(instance.inputValues ?? {}).filter((k) => !(k in states));

  const sections = useMemo(() => (sheet?.kind === 'leg' ? sectionChoices(datasets) : []), [sheet, datasets]);
  const pipes = useMemo(() => (sheet?.kind === 'leg' ? pipeChoices(datasets) : []), [sheet, datasets]);
  const mass = (kgPerM: number) =>
    `${display(kgPerM, 'linearMass', units).text} ${unitLabel('linearMass', units)}`;
  const leg =
    sheet?.kind === 'leg'
      ? legNow(instance, use, sections, pipes, part.sections?.[0]?.default ?? '')
      : undefined;
  const legName =
    leg === undefined
      ? ''
      : leg.kind === 'own'
        ? tf('supportSheet.leg.own', { mass: mass(leg.kgPerM) })
        : leg.kind === 'pipe'
          ? pipeLabel(leg.pipe?.label ?? String(leg.nps))
          : leg.section;
  const legMass =
    leg && (leg.kind === 'pipe' ? leg.pipe : leg.kind === 'own' ? undefined : leg.choice)?.kgPerM;
  const drawingLeg: DrawingProps['leg'] = leg && {
    shape: leg.kind,
    name:
      legMass === undefined ? legName : tf('supportSheet.leg.option', { name: legName, mass: mass(legMass) }),
    odMm: leg.kind === 'pipe' ? leg.pipe?.odMm : undefined,
  };

  const text = (value: number, unit: SizeRow['def']['unit']): string => {
    if (unit === 'length' || unit === 'thickness' || unit === 'linearMass')
      return display(value, unit, units, rounding).text.replace(/\.0+$/, '');
    if (unit === 'pipe') return pipeLabel(pipes.find((p) => p.nps === value)?.label ?? String(value));
    return String(Math.round(value * 1000) / 1000);
  };
  const unitOf = (unit: SizeRow['def']['unit']): string =>
    unit === 'length' || unit === 'thickness' || unit === 'linearMass'
      ? unitLabel(unit, units)
      : unit === 'count'
        ? t('supportSheet.unit.each')
        : unit === 'deg'
          ? t('supportSheet.unit.deg')
          : '';
  const nameOf = (r: SizeRow) =>
    sheet ? t(r.def.label) : (part.inputs.find((i) => i.name === r.def.input)?.label ?? r.def.input);
  const autoText = (r: SizeRow) =>
    r.auto === 0 && r.def.zero && sheet
      ? t(r.def.zero)
      : `${text(r.auto, r.def.unit)} ${unitOf(r.def.unit)}`.trim();

  /** Text → stored value, or what is wrong with it. */
  const read = (r: SizeRow, raw: string): { value: number } | { error: string } => {
    const { unit, zero, input } = r.def;
    if (unit === 'length' || unit === 'thickness') {
      const p = parse(raw, unit, units);
      if (!p.ok) return { error: p.message };
      if (p.value < 0 || (p.value === 0 && !zero))
        return { error: t(zero ? 'supportSheet.error.zero' : 'supportSheet.error.positive') };
      return p.value > 0 && p.value - r.less <= 0
        ? { error: t('supportSheet.error.positive') }
        : { value: p.value === 0 ? 0 : p.value - r.less };
    }
    if (unit === 'linearMass') {
      const p = parse(raw, unit, units);
      return p.ok
        ? p.value >= 0
          ? { value: p.value }
          : { error: t('supportSheet.error.zero') }
        : { error: p.message };
    }
    const v = Number(raw.trim().replace(',', '.'));
    if (unit === 'count')
      return Number.isInteger(v) && v >= (zero ? 0 : 1)
        ? { value: v }
        : { error: t(zero ? 'supportSheet.error.countZero' : 'supportSheet.error.count') };
    if (sheet && input === 'arc')
      return v >= 90 && v <= 180 ? { value: v } : { error: t('supportSheet.error.arc') };
    return Number.isFinite(v) ? { value: v } : { error: t('supportSheet.error.zero') };
  };

  const type = (input: string, value: number | undefined) =>
    onChange(withInput(instance, input, value), input);
  const row = (r: SizeRow) => (
    <tr key={`${r.def.input}:${r.def.label}`} data-active={active === r.def.input || undefined}>
      <td className={styles.letter}>{r.letter}</td>
      <th scope="row" className={styles.name} id={`${id}-${r.def.input}`}>
        {nameOf(r)}
      </th>
      <td className={styles.value}>
        {r.fixed ? (
          <span className={styles.fixed}>{text(r.value, r.def.unit)}</span>
        ) : r.def.unit === 'pipe' ? (
          <select
            className={styles.input}
            data-typed={r.typed || undefined}
            aria-labelledby={`${id}-${r.def.input}`}
            value={r.value}
            onChange={(e) => type(r.def.input, Number(e.target.value))}
          >
            {pipes.map((p) => (
              <option key={p.nps} value={p.nps}>
                {pipeLabel(p.label)}
              </option>
            ))}
          </select>
        ) : (
          <SizeInput
            key={r.def.input}
            name={r.def.input}
            labelledBy={`${id}-${r.def.input}`}
            typed={r.typed}
            value={r.value === 0 && r.def.zero && sheet ? '' : text(r.value, r.def.unit)}
            placeholder={r.def.zero && sheet ? t(r.def.zero) : undefined}
            check={(raw) => {
              const v = read(r, raw);
              return 'error' in v ? v.error : undefined;
            }}
            commit={(raw) => {
              if (raw.trim() === '') return type(r.def.input, undefined);
              const v = read(r, raw);
              if ('value' in v) type(r.def.input, v.value);
            }}
            onFocus={() => setActive(r.def.input)}
            onBlur={() => setActive(undefined)}
          />
        )}
      </td>
      <td className={styles.unit}>
        {r.typed ? (
          <button
            type="button"
            className={styles.undo}
            title={tf('supportSheet.automatic', { value: autoText(r) })}
            aria-label={tf('supportSheet.undoOne', { name: nameOf(r), value: autoText(r) })}
            onClick={() => type(r.def.input, undefined)}
          >
            {t('supportSheet.undo')}
          </button>
        ) : r.value === 0 && r.def.zero ? (
          ''
        ) : (
          unitOf(r.def.unit)
        )}
      </td>
    </tr>
  );

  const main = rows.filter((r) => !r.def.more);
  const more = rows.filter((r) => r.def.more);
  const table = (list: readonly SizeRow[], label: string) => (
    <table className={styles.table} aria-label={label}>
      <thead className={styles.hiddenHead}>
        <tr>
          <th scope="col">{t('supportSheet.col.letter')}</th>
          <th scope="col">{t('supportSheet.col.name')}</th>
          <th scope="col">{t('supportSheet.col.value')}</th>
          <th scope="col">{t('supportSheet.col.unit')}</th>
        </tr>
      </thead>
      <tbody>{list.map(row)}</tbody>
    </table>
  );

  const choice = sheet?.choice;
  const choiceState = choice && states[choice.input];
  const chips = (
    label: string,
    options: readonly { key: string; label: string; on: boolean; pick: () => void }[],
    undo?: () => void,
  ) => (
    <div className={styles.choice} role="group" aria-label={label}>
      <span className={styles.choiceLabel}>{label}</span>
      {options.map((o) => (
        <button key={o.key} type="button" className={styles.chip} aria-pressed={o.on} onClick={o.pick}>
          {o.label}
        </button>
      ))}
      {undo && (
        <button
          type="button"
          className={styles.undo}
          aria-label={`${t('supportSheet.undo')}: ${label}`}
          onClick={undo}
        >
          {t('supportSheet.undo')}
        </button>
      )}
    </div>
  );

  const kg = props.lines.reduce((s, l) => s + l.finishedKg, 0);
  const count = sheet?.count && Math.round(states[sheet.count.input]?.value ?? 0) * instance.qty;
  const kgText = {
    kg: display(kg, 'itemMass', units, { ...rounding, thousands: ',' }).text,
    unit: unitLabel('itemMass', units),
  };
  const check = use?.check;
  const typed = typedCount(instance);
  /** Sizes typed by hand; a chosen arrangement or section is not one. */
  const ownSizes = rows.some((r) => r.typed);
  const hiddenTyped = Object.keys(instance.inputValues ?? {}).some(
    (k) => !shown.has(k) && k !== choice?.input && !unknown.includes(k) && k !== 'NPS_leg',
  );

  return (
    <section className={styles.root} aria-labelledby={`${id}-title`} data-testid="support-sheet">
      <div className={styles.head}>
        <h3 id={`${id}-title`} className={styles.title}>
          {tf('supportSheet.title', { name: part.name })}
        </h3>
        {props.place && <span className={styles.place}>{tf('supportSheet.row', props.place)}</span>}
        {(typed > 1 || hiddenTyped) && (
          <button
            type="button"
            className={styles.undo}
            onClick={() => onChange(withoutTyped(instance), 'undo-all')}
          >
            {t('supportSheet.undoAll')}
          </button>
        )}
      </div>
      {props.onReplace && REPLACED_BY_SKIRT_BASE.includes(part.id) && (
        <div className={styles.old}>
          <span>{t('supportSheet.old')}</span>
          <button type="button" className={styles.chip} onClick={props.onReplace}>
            {t('supportSheet.oldChange')}
          </button>
        </div>
      )}
      {leg &&
        chips(
          t('supportSheet.chips.leg'),
          LEG_KINDS.map((k) => ({
            key: k,
            label: t(`supportSheet.leg.${k}`),
            on: leg.kind === k,
            pick: () => {
              if (leg.kind === k) return;
              const next = likeForLike(k, leg, sections, pipes, units === 'metric' ? 'is' : 'us');
              if (next) onChange(withLeg(instance, next), 'leg');
            },
          })),
          leg.typed ? () => onChange(withLeg(instance, undefined), 'leg') : undefined,
        )}
      {choice &&
        choiceState &&
        chips(
          t(choice.label),
          choice.options.map((o) => ({
            key: String(o.value),
            label: t(o.label),
            on: Math.round(choiceState.value) === o.value,
            // Picking the automatic arrangement again leaves it automatic.
            pick: () => type(choice.input, o.value === choiceState.auto ? undefined : o.value),
          })),
          choiceState.typed ? () => type(choice.input, undefined) : undefined,
        )}
      <div className={styles.columns}>
        {sheet && (
          <figure className={styles.figure}>
            <SupportDrawing
              kind={sheet.kind}
              v={values}
              letters={Object.fromEntries(rows.flatMap((r) => (r.letter ? [[r.def.input, r.letter]] : [])))}
              active={active}
              leg={drawingLeg}
              label={tf('supportSheet.title', { name: part.name })}
            />
            <figcaption className={styles.caption}>
              {t('supportSheet.toScale')} {sheet.kind === 'leg' && t('supportSheet.legShape')}
            </figcaption>
          </figure>
        )}
        <div className={styles.sizes}>
          {leg && leg.kind !== 'own' && (
            <label className={styles.section}>
              <span>{t(leg.kind === 'pipe' ? 'supportSheet.leg.pipeSize' : 'supportSheet.leg.section')}</span>
              {leg.kind === 'pipe' ? (
                <select
                  className={styles.input}
                  data-typed={leg.typed || undefined}
                  value={leg.nps}
                  onChange={(e) => onChange(withLeg(instance, { nps: Number(e.target.value) }), 'leg')}
                >
                  {pipes.map((p) => (
                    <option key={p.nps} value={p.nps}>
                      {tf('supportSheet.leg.option', { name: pipeLabel(p.label), mass: mass(p.kgPerM) })}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  className={styles.input}
                  data-typed={leg.typed || undefined}
                  value={leg.section}
                  onChange={(e) => onChange(withLeg(instance, { section: e.target.value }), 'leg')}
                >
                  {!leg.choice && <option value={leg.section}>{leg.section}</option>}
                  {REGIONS.map((region) => (
                    <optgroup key={region} label={t(`supportSheet.leg.group.${region}`)}>
                      {sections
                        .filter((s) => s.region === region && s.kind === leg.kind)
                        .map((s) => (
                          <option key={s.name} value={s.name}>
                            {tf('supportSheet.leg.option', { name: s.name, mass: mass(s.kgPerM) })}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              )}
            </label>
          )}
          {table(main, tf('supportSheet.title', { name: part.name }))}
          {more.length > 0 && (
            <details className={styles.more} open={more.some((r) => r.typed) || undefined}>
              <summary>{t('supportSheet.more')}</summary>
              {table(more, t('supportSheet.more'))}
            </details>
          )}
          {unknown.map((name) => (
            <div key={name} className={styles.unused}>
              <span>{tf('supportSheet.unused', { name })}</span>
              <button type="button" className={styles.undo} onClick={() => type(name, undefined)}>
                {t('supportSheet.undo')}
              </button>
            </div>
          ))}
          {props.lines.length > 0 && (
            <p className={styles.weight} data-testid="support-sheet-weight">
              {count && sheet?.count
                ? tf('supportSheet.weight', { ...kgText, n: count, what: t(sheet.count.what) })
                : tf('supportSheet.weightOne', kgText)}
            </p>
          )}
          <p className={styles.legend}>
            {t('supportSheet.legend')}{' '}
            {sheet?.table && props.onOpenTable && (
              <button
                type="button"
                className={styles.undo}
                data-testid="support-table"
                onClick={() => props.onOpenTable!(sheet.table!)}
              >
                {t('supportSheet.table')}
              </button>
            )}
          </p>
        </div>
      </div>
      {check && (
        <div className={styles.why} data-rule={check.rule} data-testid="support-why">
          <strong>{t('supportSheet.why')}</strong>
          <p>
            {[
              ...whySentences(check, sheet?.count?.what, units),
              ...(ownSizes && check.rule !== 'typed' && check.rule !== 'company'
                ? [t('supportSheet.why.ownSizes')]
                : []),
            ].join(' ')}
          </p>
        </div>
      )}
    </section>
  );
}

const pipeLabel = (nps: string): string => `NPS ${nps}`;

/** A size cell with a local draft: valid text is stored as typed, blank goes back to automatic, wrong text says why. */
function SizeInput({
  name,
  labelledBy,
  value,
  placeholder,
  typed,
  check,
  commit,
  onFocus,
  onBlur,
}: {
  name: string;
  labelledBy: string;
  value: string;
  placeholder?: string | undefined;
  typed: boolean;
  check: (text: string) => string | undefined;
  commit: (text: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const errorId = useId();
  const error = draft === undefined || draft.trim() === '' ? undefined : check(draft);
  return (
    <>
      <input
        name={`support-${name}`}
        className={styles.input}
        data-typed={typed || undefined}
        inputMode="decimal"
        autoComplete="off"
        aria-labelledby={labelledBy}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        placeholder={placeholder}
        value={draft ?? value}
        onFocus={(e) => {
          e.target.select();
          onFocus();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(undefined);
          if (e.key === 'Enter' && draft !== undefined && error === undefined) {
            commit(draft);
            setDraft(undefined);
          }
        }}
        onBlur={() => {
          if (draft !== undefined && error === undefined && draft.trim() !== value) commit(draft);
          setDraft(undefined);
          onBlur();
        }}
      />
      {error && (
        <span id={errorId} className={styles.error} role="alert">
          {error}
        </span>
      )}
    </>
  );
}
