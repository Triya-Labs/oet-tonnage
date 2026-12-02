import { useRef, useState } from 'react';
import { userHasActed } from './motion';

/**
 * Accent wash on a value that changed (UI-DESIGN §3): returns `undefined` until `value` changes after the person
 * has acted, then alternates `'a'`/`'b'` so each change restarts the CSS animation (`[data-wash]` in
 * `styles/motion.css`) without adding DOM. The first value, a value arriving from nothing and any change before the
 * first key or click never wash (nothing moves on page load). An `undefined` in between (a result being
 * re-evaluated) is skipped: the next value is compared with the last one shown.
 */
export function useChangeWash<T>(
  value: T,
  { from }: { from?: (prev: T) => boolean } = {},
): 'a' | 'b' | undefined {
  const prev = useRef(value);
  const [n, setN] = useState(0);
  if (value !== undefined && prev.current !== value) {
    const before = prev.current;
    prev.current = value;
    if (before !== undefined && (from?.(before) ?? true) && userHasActed()) setN((k) => k + 1);
  }
  return n === 0 ? undefined : n % 2 === 1 ? 'a' : 'b';
}
