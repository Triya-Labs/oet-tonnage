// The one editor EditableTable mounts, on the active cell only (ADR-0003: cells render as text).
// Text and number cells get an input; select cells get a type-ahead combobox. The editor reports
// keys it does not own (Enter, Tab, Esc, arrows in "replace" mode) back to the table.

import { useId, useState, type KeyboardEvent } from 'react';
import { t } from '../../app/i18n';
import { filterOptions, type SelectOption } from './columns';
import styles from './EditableTable.module.css';

/**
 * `replace`: editing started by typing over the cell, so arrows commit and move (as in Excel).
 * `edit`: started with Enter, F2 or a double click, so arrows move the caret.
 */
export type EditMode = 'replace' | 'edit';

/** How an edit ends. `move` is the direction to go after committing. */
export type EditorExit =
  | { kind: 'commit'; text: string; option?: SelectOption; move: 'down' | 'up' | 'next' | 'prev' | 'none' }
  | { kind: 'cancel' };

interface Props {
  label: string;
  initialText: string;
  mode: EditMode;
  options?: readonly SelectOption[] | undefined;
  error?: string | undefined;
  errorId: string;
  align: 'start' | 'end';
  onExit: (exit: EditorExit) => void;
  /** Focus left the editor without a key: commit if it parses, otherwise drop it. */
  onBlurCommit: (text: string) => void;
  onTextChange?: () => void;
}

export function CellEditor(props: Props) {
  const { label, initialText, mode, options, error, errorId, align, onExit, onBlurCommit } = props;
  const [text, setText] = useState(initialText);
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  const isSelect = options !== undefined;
  const matches = isSelect ? filterOptions(options, text) : [];
  const active = matches[Math.min(highlight, matches.length - 1)];

  const commit = (move: 'down' | 'up' | 'next' | 'prev' | 'none') => {
    // In a select, Enter/Tab take the highlighted option when the text is not empty.
    const option = isSelect && text.trim() !== '' ? active : undefined;
    onExit(option ? { kind: 'commit', text, option, move } : { kind: 'commit', text, move });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const arrowsMove = mode === 'replace' && !isSelect;
    let handled = true;
    switch (e.key) {
      case 'Enter':
        commit(e.shiftKey ? 'up' : 'down');
        break;
      case 'Tab':
        commit(e.shiftKey ? 'prev' : 'next');
        break;
      case 'Escape':
        onExit({ kind: 'cancel' });
        break;
      case 'ArrowDown':
        if (isSelect) setHighlight((h) => Math.min(h + 1, Math.max(0, matches.length - 1)));
        else if (arrowsMove) commit('down');
        else handled = false;
        break;
      case 'ArrowUp':
        if (isSelect) setHighlight((h) => Math.max(0, h - 1));
        else if (arrowsMove) commit('up');
        else handled = false;
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
        if (arrowsMove) commit(e.key === 'ArrowLeft' ? 'prev' : 'next');
        else handled = false;
        break;
      default:
        handled = false;
    }
    // Keys the editor owns never reach the table (or the workbench's Escape handler).
    e.stopPropagation();
    if (handled) e.preventDefault();
  };

  return (
    <div className={styles.editor}>
      <input
        // The editor mounts because the user asked to edit this cell; focus belongs here.
        autoFocus
        className={`${styles.input} ${align === 'end' ? 'num' : ''}`}
        data-align={align}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setHighlight(0);
          props.onTextChange?.();
        }}
        onFocus={(e) => {
          if (mode === 'replace') {
            const end = e.target.value.length;
            e.target.setSelectionRange(end, end);
          } else e.target.select();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => onBlurCommit(isSelect && text.trim() !== '' && active ? active.label : text)}
        {...(isSelect && {
          role: 'combobox',
          'aria-autocomplete': 'list' as const,
          'aria-expanded': true,
          'aria-controls': listId,
          'aria-activedescendant': active ? `${listId}-${matches.indexOf(active)}` : undefined,
        })}
      />
      {isSelect && (
        <ul id={listId} role="listbox" aria-label={label} className={styles.listbox}>
          {matches.length === 0 && <li className={styles.noOptions}>{t('table.noOptions')}</li>}
          {matches.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o === active}
              className={styles.option}
              // mousedown, not click: keep focus in the input so blur does not commit first.
              onMouseDown={(e) => {
                e.preventDefault();
                onExit({ kind: 'commit', text: o.label, option: o, move: 'none' });
              }}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
