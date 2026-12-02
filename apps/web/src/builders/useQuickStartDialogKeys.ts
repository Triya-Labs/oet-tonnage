// Key handling shared by the quick-start forms added with the template registry (ADR-0081).
import { useRef, type KeyboardEvent } from 'react';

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
