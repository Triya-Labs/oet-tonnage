import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './IconButton.module.css';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & {
  /** Accessible name and tooltip; every icon has one (docs/UI-DESIGN.md §3). */
  label: string;
  children: ReactNode;
};

/** A square icon button. Icons come from lucide at 18 px with a 1.5 px stroke. */
export function IconButton({ label, className, children, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      title={label}
      className={`${styles.button} ${className ?? ''}`}
    >
      {children}
    </button>
  );
}
