// One box of the custom part sheet: a number, or a formula that starts with =. What is typed counts at once; text that
// cannot be read stays in the box with the reason, and the last good value stays in the weight.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../app/i18n';
import { tf } from '../components/table/text';
import { useSheet } from './context';
import { insertName, numberText, readText, textOf, unitText, type Typed } from './sheet';
import type { FieldUnit, FieldValue } from './shapes';
import styles from './CustomPart.module.css';

export interface SizeBoxProps {
  label: string;
  /** Shown in place of the label: the Outside / Inside choice. */
  labelSlot?: ReactNode;
  hideLabel?: boolean;
  value: FieldValue | undefined;
  unit: FieldUnit;
  /** What a formula works out to, SI. */
  result?: number | undefined;
  negative?: boolean;
  placeholder?: string | undefined;
  /** Another way to read the text (a steel section). */
  read?: ((text: string) => Typed) | undefined;
  /** Id of a list of suggestions. */
  list?: string | undefined;
  /** Stores the value; returns what is wrong with it, if the part cannot take it. */
  commit: (value: FieldValue, key?: string) => string | undefined | void;
  /** A blank box is allowed and means this. */
  clear?: (() => void) | undefined;
  wide?: boolean;
  /** Something wrong that shows with this box though its text is fine. */
  problem?: string | undefined;
  /** The value is the engineer's own, not the automatic one. */
  typed?: boolean | undefined;
  /** Unit beside the box when `unit` has none of its own. */
  unitName?: string | undefined;
  onActive?: ((on: boolean) => void) | undefined;
}

export function SizeBox(p: SizeBoxProps) {
  const sheet = useSheet();
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string>();
  const [refused, setRefused] = useState<string>();
  const [left, setLeft] = useState(true);
  const stored = textOf(p.value, p.unit, sheet.part, sheet.names);
  const text = draft ?? stored;

  const read = (raw: string): Typed =>
    p.read ? p.read(raw) : readText(raw, p.unit, sheet.part, sheet.names, { negative: p.negative === true });
  /** Stores the text if it can be read; false when it stays in the box as typed. */
  const take = (raw: string, key?: string): boolean => {
    if (raw.trim() === '' && p.clear) {
      p.clear();
      setRefused(undefined);
      return true;
    }
    const r = read(raw);
    const why = r.ok ? p.commit(r.value, key) : r.message;
    setRefused(why ?? undefined);
    return !why;
  };
  const settle = (raw: string, key?: string) => setDraft(take(raw, key) ? undefined : raw);

  const { register } = sheet;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    register(el, {
      el,
      insert: (label) => {
        const next = insertName(
          el.value,
          label,
          el.selectionStart ?? undefined,
          el.selectionEnd ?? undefined,
        );
        take(next.text);
        setDraft(next.text);
        el.focus();
        requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
      },
      paste: (raw) => settle(raw, 'paste'),
    });
    return () => register(el, undefined);
  });

  // An automatic size can change just after the user moved into its box, while the vessel is weighed again. The browser
  // then drops the selection, and typing 300 over 300 would give 300300.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && document.activeElement === el && draft === undefined) el.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the stored text changes under the caret
  }, [stored]);

  const error = left ? (refused ?? p.problem) : undefined;
  const formula = typeof p.value === 'string' && p.result !== undefined && !p.read;
  const unit = p.unitName ?? unitText(p.unit, sheet.units);
  return (
    <div
      className={styles.field}
      data-wide={p.wide || undefined}
      // A formula shows in full: the box is as wide as its text, within what the line allows.
      style={text.length > 9 ? { flexBasis: `${Math.min(text.length + 8, 34)}ch` } : undefined}
    >
      {p.labelSlot}
      <label htmlFor={id} className={p.hideLabel || p.labelSlot ? 'visually-hidden' : styles.fieldLabel}>
        {p.label}
      </label>
      <span className={styles.box} data-invalid={error ? true : undefined}>
        <input
          ref={ref}
          id={id}
          data-box=""
          className={styles.input}
          data-formula={text.trimStart().startsWith('=') || undefined}
          data-typed={p.typed || undefined}
          autoComplete="off"
          spellCheck={false}
          list={p.list}
          placeholder={p.placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-e` : formula ? `${id}-r` : undefined}
          value={text}
          onFocus={(e) => {
            setLeft(false);
            p.onActive?.(true);
            sheet.activate(e.currentTarget);
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            take(e.target.value);
          }}
          onBlur={() => {
            setLeft(true);
            p.onActive?.(false);
            if (draft !== undefined) settle(draft);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              sheet.move(e.currentTarget, 0);
            } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !p.list) {
              e.preventDefault();
              sheet.move(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Escape' && draft !== undefined && draft !== stored) {
              // Leaves the wrong text, not the sheet.
              e.preventDefault();
              e.stopPropagation();
              setDraft(undefined);
              setRefused(undefined);
            }
          }}
          onPaste={(e) => {
            const block = e.clipboardData.getData('text/plain').replace(/\r?\n$/, '');
            if (!/[\t\n]/.test(block)) return;
            e.preventDefault();
            sheet.pasteBlock(e.currentTarget, block);
          }}
        />
        {unit && <span className={styles.unit}>{unit}</span>}
      </span>
      {formula && !error && (
        <span id={`${id}-r`} className={styles.result}>
          {`= ${numberText(p.result!, p.unit, sheet.units)}${unit && unit !== '°' ? ' ' : ''}${unit}`}
        </span>
      )}
      {error && (
        <span id={`${id}-e`} role="alert" className={styles.error}>
          {refused && draft !== undefined && stored !== ''
            ? tf('customPart.error.kept', { message: error, value: stored })
            : error}
        </span>
      )}
    </div>
  );
}

export function Choice({
  label,
  hideLabel,
  value,
  options,
  onChange,
  asLabel,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  options: readonly { value: string; label: string; group?: string }[];
  onChange: (value: string) => void;
  asLabel?: boolean;
}) {
  const id = useId();
  const groups = [...new Set(options.map((o) => o.group))];
  const list = (g: string | undefined) =>
    options
      .filter((o) => o.group === g)
      .map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ));
  const select = (
    <select
      id={id}
      className={asLabel ? styles.labelSelect : styles.select}
      aria-label={asLabel ? t('customPart.f.basis') : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {groups.map((g) =>
        g === undefined ? (
          list(g)
        ) : (
          <optgroup key={g} label={g}>
            {list(g)}
          </optgroup>
        ),
      )}
    </select>
  );
  if (asLabel) return select;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.fieldLabel}>
        {label}
      </label>
      {select}
    </div>
  );
}
