import { useEffect, useRef, useState } from 'react';

/**
 * Screen-reader text for the weight schedule (WCAG 4.1.3, docs/UI-DESIGN.md §6). The schedule itself is not a live
 * region: it re-renders on every keystroke, and a polite region would read the whole list each time. This returns
 * the sentence for a visually hidden `role="status"` instead: empty until a weight changes after the first result
 * for this equipment, and then updated once the edits pause for `settleMs`, so typing a number announces once.
 * Opening or switching equipment announces nothing (focus and the tab heading already say where you are).
 */
export function useWeightAnnouncement(
  equipmentId: string | undefined,
  /** The sentence for the current weights; undefined while there is no result. A new string is a change. */
  sentence: string | undefined,
  settleMs = 800,
): string {
  const [announced, setAnnounced] = useState('');
  const last = useRef<{ id: string | undefined; sentence: string | undefined }>({
    id: equipmentId,
    sentence,
  });

  useEffect(() => {
    const before = last.current;
    if (before.id !== equipmentId) {
      last.current = { id: equipmentId, sentence };
      setAnnounced('');
      return;
    }
    // While the kernel re-evaluates there is no sentence; the last real one stays the reference for the next.
    if (sentence === undefined) return;
    last.current = { id: equipmentId, sentence };
    if (before.sentence === undefined || before.sentence === sentence) return;
    const timer = setTimeout(() => setAnnounced(sentence), settleMs);
    return () => clearTimeout(timer);
  }, [equipmentId, sentence, settleMs]);

  return announced;
}
