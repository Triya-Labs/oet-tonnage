// Labelled field with its error line for the quick-start forms added with the template registry (ADR-0081); the
// dialog's key handling is in useQuickStartDialogKeys.ts. The vessel, exchanger and tank forms keep their own copies.
import { useId, type ReactNode } from 'react';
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
