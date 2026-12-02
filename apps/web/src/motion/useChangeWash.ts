import { useState } from 'react';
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
  const [state, setState] = useState<{ last: T; n: number }>({ last: value, n: 0 });
  if (value !== undefined && state.last !== value) {
    const washed = state.last !== undefined && (from?.(state.last) ?? true) && userHasActed();
    setState({ last: value, n: washed ? state.n + 1 : state.n });
  }
  return state.n === 0 ? undefined : state.n % 2 === 1 ? 'a' : 'b';
}
