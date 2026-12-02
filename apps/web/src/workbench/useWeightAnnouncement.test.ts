import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWeightAnnouncement } from './useWeightAnnouncement';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const props = (id: string | undefined, sentence: string | undefined) => ({ id, sentence });

describe('useWeightAnnouncement', () => {
  it('announces nothing for the first result or for a switch of equipment', () => {
    const { result, rerender } = renderHook(({ id, sentence }) => useWeightAnnouncement(id, sentence), {
      initialProps: props('a', undefined),
    });
    rerender(props('a', 'V-101 weights: 1'));
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current).toBe('');
    rerender(props('b', 'C-101 weights: 7'));
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current).toBe('');
  });

  it('announces a changed result once, after edits pause', () => {
    const { result, rerender } = renderHook(({ id, sentence }) => useWeightAnnouncement(id, sentence, 800), {
      initialProps: props('a', 'V-101 weights: 1'),
    });
    rerender(props('a', 'V-101 weights: 2'));
    act(() => void vi.advanceTimersByTime(500));
    rerender(props('a', 'V-101 weights: 3')); // typing continues: the earlier sentence is dropped
    act(() => void vi.advanceTimersByTime(700));
    expect(result.current).toBe('');
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current).toBe('V-101 weights: 3');
  });

  it('keeps the last result as the reference while the kernel re-evaluates', () => {
    const { result, rerender } = renderHook(({ id, sentence }) => useWeightAnnouncement(id, sentence, 800), {
      initialProps: props('a', 'V-101 weights: 1'),
    });
    rerender(props('a', undefined)); // re-evaluating
    rerender(props('a', 'V-101 weights: 2'));
    act(() => void vi.advanceTimersByTime(900));
    expect(result.current).toBe('V-101 weights: 2');
  });

  it('stays silent when the sentence did not change', () => {
    const { result, rerender } = renderHook(({ id, sentence }) => useWeightAnnouncement(id, sentence), {
      initialProps: props('a', 'V-101 weights: 1'),
    });
    rerender(props('a', 'V-101 weights: 1'));
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current).toBe('');
  });
});
