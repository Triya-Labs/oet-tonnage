// Shared pieces of the quick-start forms added with the template registry (ADR-0081): a labelled field with its
// error line, and the dialog's key handling (Esc cancels, Tab stays inside). The vessel, exchanger and tank
// forms keep their own copies from before the registry.
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import styles from './QuickStartDialog.module.css';

export function QuickStartField({
  label,
  unit,
  title,
  error,
  wide,
  children,
}: {
  label: string;
  unit?: string;
  title?: string;
  error: string | undefined;
  wide?: boolean;
  children: (ids: { inputId: string; errorId: string | undefined }) => ReactNode;
}) {
  const inputId = useId();
  const errorId = useId();
  return (
    <div className={`${styles.field} ${wide ? styles.wide : ''}`} title={title}>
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

/** Ref and `onKeyDown` for the dialog element: Esc calls `close`; Tab and Shift+Tab wrap inside the dialog. */
export function useQuickStartDialogKeys(close: () => void) {
  const dialogRef = useRef<HTMLDivElement>(null);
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
        'input:not([tabindex="-1"]), select, textarea, button:not(:disabled)',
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
  return { dialogRef, onKeyDown };
}
