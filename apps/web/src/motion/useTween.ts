import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion, tokenMs, userHasActed } from './motion';

/**
 * Eases a displayed number to its new value over `--dur-tick` (UI-DESIGN §3, "weights tick"). Returns the value to
 * show *while it moves* (`undefined` at rest): the caller formats it with the same formatter as the final
 * value and the final text is always the kernel's number, so the tick only decorates what is already shown.
 * No tick on the first value, to a missing value, before the first interaction or under reduced motion; a missing
 * value (a result being re-evaluated) leaves the last one as the starting point.
 */
export function useTween(target: number | undefined): number | undefined {
  const shown = useRef(target);
  // The moving value belongs to the target it was computed for, so a stale one is never returned.
  const [moving, setMoving] = useState<{ target: number | undefined; value: number | undefined }>({
    target: undefined,
    value: undefined,
  });

  useEffect(() => {
    if (target === undefined) return;
    const from = shown.current;
    shown.current = target;
    const ms = tokenMs('--dur-tick');
    if (from === undefined || from === target || ms <= 0 || prefersReducedMotion() || !userHasActed()) return;
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      // ease-out cubic, close to --ease-out (0.2, 0, 0, 1); the last frame hands back to the real figure
      setMoving({ target, value: p >= 1 ? undefined : from + (target - from) * (1 - (1 - p) ** 3) });
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return moving.target === target ? moving.value : undefined;
}
