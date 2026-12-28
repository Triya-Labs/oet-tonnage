// Column-mapping dialog shown on the first multi-cell paste into a table (UI-DESIGN §4, ADR-0030).
// The user confirms which pasted column fills which table column, whether the first row is a
// header, and where the rows go. The confirmed mapping is remembered for later pastes of the same
// shape, so a 300-row paste is one action after the first time.

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../app/i18n';
import { isEditable, type Column } from './columns';
import {
  dataLines,
  guessAnswer,
  guessMapping,
  positionalTargets,
  type PasteMapping,
  type PasteMode,
  type PasteQuestion,
} from './paste';
import { tf } from './text';
import styles from './EditableTable.module.css';

interface Props<R> {
  tableLabel: string;
  columns: readonly Column<R>[];
  grid: readonly (readonly string[])[];
  initial: PasteMapping;
  startColumnId: string | undefined;
  /** 1-based row the overwrite starts at, or undefined when the table has no rows to overwrite. */
  overwriteFrom: number | undefined;
  /** False for a table with a fixed set of rows: only "overwrite" is offered. */
  canAppend?: boolean;
  onApply: (mapping: PasteMapping, mode: PasteMode) => void;
  onCancel: () => void;
  /** Asked when its column is filled. */
  question?: PasteQuestion | undefined;
  /**
   * Where the dialog is mounted. A table inside a modal `<dialog>` (the part editor) passes that dialog: the
   * page body sits under the modal's top layer, so a dialog portalled there could not be clicked.
   */
  container?: Element | null | undefined;
}

const SAMPLES = 3;

function columnLetter(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function PasteDialog<R>(props: Props<R>) {
  const { columns, grid, initial, startColumnId, overwriteFrom, onApply, onCancel } = props;
  const canAppend = props.canAppend !== false;
  const [mapping, setMapping] = useState<PasteMapping>(initial);
  const [mode, setMode] = useState<PasteMode>(overwriteFrom === undefined ? 'append' : 'overwrite');
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const editable = columns.filter((c) => isEditable(c));
  const width = grid[0]?.length ?? 0;
  const lines = dataLines(grid, mapping.hasHeader);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('input, select, button')?.focus();
  }, []);

  // The answer follows the guess until the user picks one.
  const { question } = props;
  const [picked, setPicked] = useState<string>();
  const guessed = guessAnswer(question, grid, mapping);
  const answer = guessed === undefined ? undefined : (picked ?? guessed);

  const targets = mapping.targets.filter((x): x is string => x !== null);
  const duplicate = targets.find((id, i) => targets.indexOf(id) !== i);
  const problem = duplicate
    ? tf('paste.duplicateTarget', { column: editable.find((c) => c.id === duplicate)?.header ?? duplicate })
    : targets.length === 0
      ? t('paste.nothingMapped')
      : undefined;

  const setHeader = (hasHeader: boolean) => {
    const guess = guessMapping(columns, grid, startColumnId);
    setMapping(
      hasHeader
        ? guess.hasHeader
          ? guess
          : { hasHeader, targets: mapping.targets }
        : { hasHeader, targets: positionalTargets(columns, width, startColumnId) },
    );
  };

  // Focus stays in the dialog: Tab cycles, Escape cancels.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [
      ...(dialogRef.current?.querySelectorAll<HTMLElement>('input, select, button:not(:disabled)') ?? []),
    ];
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

  return createPortal(
    <div className={styles.scrim}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {t('paste.title')}
        </h2>
        <p className={styles.dialogText}>{tf('paste.summary', { rows: lines.length, cols: width })}</p>
        <label className={styles.checkLabel}>
          <input type="checkbox" checked={mapping.hasHeader} onChange={(e) => setHeader(e.target.checked)} />
          {t('paste.hasHeader')}
        </label>
        <div className={styles.mappingScroll}>
          <table className={styles.mapping}>
            <thead>
              <tr>
                <th scope="col">{t('paste.source')}</th>
                <th scope="col">{t('paste.sample')}</th>
                <th scope="col">{t('paste.target')}</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: width }, (_, i) => {
                const name = mapping.hasHeader && grid[0]?.[i] ? grid[0][i] : columnLetter(i);
                const samples = lines
                  .slice(0, SAMPLES)
                  .map((l) => l.cells[i] ?? '')
                  .filter((s) => s !== '');
                return (
                  <tr key={i}>
                    <th scope="row">{name}</th>
                    <td className={styles.samples}>{samples.join(' · ')}</td>
                    <td>
                      <select
                        aria-label={`${t('paste.target')}: ${name}`}
                        value={mapping.targets[i] ?? ''}
                        onChange={(e) => {
                          const next = [...mapping.targets];
                          next[i] = e.target.value === '' ? null : e.target.value;
                          setMapping({ ...mapping, targets: next });
                        }}
                      >
                        <option value="">{t('paste.skip')}</option>
                        {editable.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.unit ? `${c.header} (${c.unit})` : c.header}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {question && answer !== undefined && (
          <fieldset className={styles.modes}>
            <legend>{question.label}</legend>
            {question.options.map((o) => (
              <label key={o.value} className={styles.checkLabel}>
                <input
                  type="radio"
                  name={`${titleId}-answer`}
                  checked={answer === o.value}
                  onChange={() => setPicked(o.value)}
                />
                {o.label}
              </label>
            ))}
          </fieldset>
        )}
        <fieldset className={styles.modes}>
          <legend>{t('paste.mode')}</legend>
          {overwriteFrom !== undefined && (
            <label className={styles.checkLabel}>
              <input
                type="radio"
                name={`${titleId}-mode`}
                checked={mode === 'overwrite'}
                onChange={() => setMode('overwrite')}
              />
              {tf('paste.overwrite', { n: overwriteFrom })}
            </label>
          )}
          {canAppend && (
            <label className={styles.checkLabel}>
              <input
                type="radio"
                name={`${titleId}-mode`}
                checked={mode === 'append'}
                onChange={() => setMode('append')}
              />
              {t('paste.append')}
            </label>
          )}
        </fieldset>
        <p className={styles.dialogHint}>{t('paste.remember')}</p>
        {problem && (
          <p className={styles.dialogError} role="alert">
            {problem}
          </p>
        )}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.button} onClick={onCancel}>
            {t('paste.cancel')}
          </button>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={problem !== undefined}
            onClick={() => {
              const { answer: _old, ...rest } = mapping;
              onApply(answer === undefined ? rest : { ...rest, answer }, mode);
            }}
          >
            {t('paste.apply')}
          </button>
        </div>
      </div>
    </div>,
    props.container ?? document.body,
  );
}
