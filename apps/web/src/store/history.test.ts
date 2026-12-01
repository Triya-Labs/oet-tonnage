import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, canRedo, canUndo, commit, createHistory, redo, undo } from './history';

// Values are plain objects so the tests can check identity: the history keeps the very references it was
// given (immutable documents share structure), it never copies them.
const doc = (n: number) => ({ n });

describe('history', () => {
  it('starts with nothing to undo or redo', () => {
    const h = createHistory(doc(0));
    expect(h.present).toEqual({ n: 0 });
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
  });

  it('undoes and redoes commits in order, keeping the same references', () => {
    const d0 = doc(0);
    const d1 = doc(1);
    const d2 = doc(2);
    let h = createHistory(d0);
    h = commit(h, d1, { at: 0 });
    h = commit(h, d2, { at: 5000 });
    expect(h.past).toEqual([d0, d1]);
    h = undo(h);
    expect(h.present).toBe(d1);
    h = undo(h);
    expect(h.present).toBe(d0);
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    h = redo(h);
    expect(h.present).toBe(d2);
    expect(canRedo(h)).toBe(false);
  });

  it('undo and redo at the ends return the history unchanged', () => {
    const h = createHistory(doc(0));
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('a new commit after an undo drops the redo branch', () => {
    let h = commit(createHistory(doc(0)), doc(1), { at: 0 });
    h = undo(h);
    h = commit(h, doc(9), { at: 10_000 });
    expect(h.present).toEqual({ n: 9 });
    expect(canRedo(h)).toBe(false);
    expect(h.past).toEqual([{ n: 0 }]);
  });

  it('committing the present itself is a no-op (an edit that changed nothing)', () => {
    const d0 = doc(0);
    const h = createHistory(d0);
    expect(commit(h, d0, { at: 0 })).toBe(h);
  });

  it('coalesces commits with the same key inside the window into one undo step (typing in a field)', () => {
    // Typing "V-1" in the tag field: three commits 300 ms apart with key "tag" → one step back to d0.
    const d0 = doc(0);
    let h = createHistory(d0);
    h = commit(h, doc(1), { key: 'tag', at: 1000 });
    h = commit(h, doc(2), { key: 'tag', at: 1300 });
    h = commit(h, doc(3), { key: 'tag', at: 1600 });
    expect(h.past).toEqual([d0]);
    expect(undo(h).present).toBe(d0);
  });

  it('measures the coalescing window from the last commit, and a different key always starts a new step', () => {
    let h = createHistory(doc(0));
    h = commit(h, doc(1), { key: 'tag', at: 0 });
    // 999 ms later: same step (window 1000 ms).
    h = commit(h, doc(2), { key: 'tag', at: 999 });
    expect(h.past).toHaveLength(1);
    // 1000 ms after the last commit: a new step.
    h = commit(h, doc(3), { key: 'tag', at: 1999 });
    expect(h.past).toHaveLength(2);
    // Different key 1 ms later: a new step.
    h = commit(h, doc(4), { key: 'qty', at: 2000 });
    expect(h.past).toHaveLength(3);
    // No key: never coalesced.
    h = commit(h, doc(5), { at: 2001 });
    h = commit(h, doc(6), { at: 2002 });
    expect(h.past).toHaveLength(5);
  });

  it('an undo ends a coalescing run', () => {
    let h = createHistory(doc(0));
    h = commit(h, doc(1), { key: 'tag', at: 0 });
    h = commit(h, doc(2), { key: 'x', at: 10 });
    h = undo(h); // back to doc(1)
    h = commit(h, doc(3), { key: 'tag', at: 20 });
    expect(h.past).toEqual([{ n: 0 }, { n: 1 }]);
  });

  it(`keeps at most ${HISTORY_LIMIT} undo steps, dropping the oldest`, () => {
    let h = createHistory(doc(0));
    for (let i = 1; i <= HISTORY_LIMIT + 5; i++) h = commit(h, doc(i), { at: i * 10_000 });
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    // Oldest kept is doc(5): docs 0…4 were dropped (HISTORY_LIMIT + 5 commits, + the initial = +6 docs).
    expect(h.past[0]).toEqual({ n: 5 });
  });

  it('honours a custom limit', () => {
    let h = createHistory(doc(0));
    for (let i = 1; i <= 4; i++) h = commit(h, doc(i), { at: i * 10_000, limit: 2 });
    expect(h.past).toEqual([{ n: 2 }, { n: 3 }]);
  });
});
