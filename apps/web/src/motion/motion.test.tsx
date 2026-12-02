import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFabricationDelta } from '../workbench/useFabricationDelta';
import { resetUserActed, userHasActed } from './motion';
import { useChangeWash } from './useChangeWash';
import { useDrawIn } from './useDrawIn';
import { useRef } from 'react';

function act1() {
  document.dispatchEvent(new Event('pointerdown'));
}

beforeEach(() => {
  resetUserActed();
  document.documentElement.style.setProperty('--dur-draw', '420ms');
  document.documentElement.style.setProperty('--draw-stagger', '18ms');
  document.documentElement.style.setProperty('--dur-delta', '2000ms');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('userHasActed', () => {
  it('is false until the first pointer or key press', () => {
    expect(userHasActed()).toBe(false);
    act1();
    expect(userHasActed()).toBe(true);
  });
});

describe('useChangeWash', () => {
  it('washes only a change after the person acted, and alternates to restart the animation', () => {
    const { result, rerender } = renderHook(({ v }) => useChangeWash(v), { initialProps: { v: '1.00' } });
    expect(result.current).toBeUndefined();
    rerender({ v: '2.00' }); // before any interaction: page load / async result, no wash
    expect(result.current).toBeUndefined();
    act1();
    rerender({ v: '3.00' });
    expect(result.current).toBe('a');
    rerender({ v: '4.00' });
    expect(result.current).toBe('b');
    rerender({ v: '4.00' });
    expect(result.current).toBe('b');
  });

  it('does not wash a value that arrives from nothing', () => {
    act1();
    const { result, rerender } = renderHook(({ v }) => useChangeWash(v), {
      initialProps: { v: undefined as string | undefined },
    });
    rerender({ v: '1.00' });
    expect(result.current).toBeUndefined();
  });
});

describe('useFabricationDelta', () => {
  const run = (id: string | undefined, kg: number | undefined) => ({ id, kg });

  it('shows the signed change for 2 s, then clears', () => {
    vi.useFakeTimers();
    act1();
    const { result, rerender } = renderHook(
      ({ id, kg }) => useFabricationDelta(id, kg, 'metric', undefined),
      { initialProps: run('e1', 12000) },
    );
    expect(result.current).toBeNull();
    rerender(run('e1', 12590));
    expect(result.current?.text).toBe('+0.59 t');
    act(() => vi.advanceTimersByTime(1999));
    expect(result.current?.text).toBe('+0.59 t');
    act(() => vi.advanceTimersByTime(2));
    expect(result.current).toBeNull();
  });

  it('shows nothing on switching equipment or before the first interaction', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ id, kg }) => useFabricationDelta(id, kg, 'metric', undefined),
      { initialProps: run('e1', 12000) },
    );
    rerender(run('e1', 13000)); // no interaction yet
    expect(result.current).toBeNull();
    act1();
    rerender(run('e2', 20000)); // another equipment
    expect(result.current).toBeNull();
  });

  it('stays until the next edit under reduced motion', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    act1();
    const { result, rerender } = renderHook(
      ({ id, kg }) => useFabricationDelta(id, kg, 'metric', undefined),
      { initialProps: run('e1', 12000) },
    );
    rerender(run('e1', 12590));
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current?.text).toBe('+0.59 t');
    rerender(run('e1', 12000));
    expect(result.current?.text).toBe('−0.59 t');
  });
});

describe('useDrawIn', () => {
  function Host({ id }: { id: string }) {
    const ref = useRef<HTMLDivElement>(null);
    useDrawIn(ref, id);
    return (
      <div ref={ref} data-testid="host">
        <svg>
          <path className="sk-line" />
          <path className="sk-line" />
        </svg>
      </div>
    );
  }

  it('marks the sketch with a stagger step per drawn element and unmarks it after the run', () => {
    vi.useFakeTimers();
    act1();
    const { getByTestId, container } = render(<Host id="e1" />);
    expect(getByTestId('host').dataset['draw']).toBe('on');
    const steps = [...container.querySelectorAll<SVGElement>('.sk-line')].map((n) =>
      n.style.getPropertyValue('--i'),
    );
    expect(steps).toEqual(['0', '1']);
    act(() => vi.advanceTimersByTime(420 + 20 * 18 + 61));
    expect(getByTestId('host').dataset['draw']).toBeUndefined();
  });

  it('does nothing on page load (before any interaction)', () => {
    const { getByTestId } = render(<Host id="e1" />);
    expect(getByTestId('host').dataset['draw']).toBeUndefined();
  });

  it('does nothing under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    act1();
    const { getByTestId } = render(<Host id="e1" />);
    expect(getByTestId('host').dataset['draw']).toBeUndefined();
  });
});

describe('a result being re-evaluated', () => {
  it('keeps the last value as the reference (wash and delta compare across the gap)', () => {
    act1();
    const wash = renderHook(({ v }) => useChangeWash(v), { initialProps: { v: 1 as number | undefined } });
    wash.rerender({ v: undefined });
    wash.rerender({ v: 2 });
    expect(wash.result.current).toBe('a');

    vi.useFakeTimers();
    const delta = renderHook(({ kg }) => useFabricationDelta('e1', kg, 'metric', undefined), {
      initialProps: { kg: 12000 as number | undefined },
    });
    delta.rerender({ kg: undefined });
    delta.rerender({ kg: 12590 });
    expect(delta.result.current?.text).toBe('+0.59 t');
  });
});
