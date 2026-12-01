import { describe, expect, it } from 'vitest';
import { moveCell, navKey, PAGE_ROWS } from './nav';

const dims = { rows: 3, cols: 4 };

describe('moveCell', () => {
  it('moves with the arrows and stops at the edges', () => {
    expect(moveCell({ row: 1, col: 1 }, 'up', dims)).toEqual({ row: 0, col: 1 });
    expect(moveCell({ row: 0, col: 1 }, 'up', dims)).toEqual({ row: 0, col: 1 });
    expect(moveCell({ row: 2, col: 1 }, 'down', dims)).toEqual({ row: 2, col: 1 });
    expect(moveCell({ row: 1, col: 0 }, 'left', dims)).toEqual({ row: 1, col: 0 });
    expect(moveCell({ row: 1, col: 3 }, 'right', dims)).toEqual({ row: 1, col: 3 });
  });

  it('Tab wraps to the next row and leaves the grid after the last cell', () => {
    expect(moveCell({ row: 0, col: 3 }, 'next', dims)).toEqual({ row: 1, col: 0 });
    expect(moveCell({ row: 2, col: 3 }, 'next', dims)).toBeNull();
    expect(moveCell({ row: 1, col: 0 }, 'prev', dims)).toEqual({ row: 0, col: 3 });
    expect(moveCell({ row: 0, col: 0 }, 'prev', dims)).toBeNull();
  });

  it('Home/End go along the row, Ctrl+Home/End to the corners', () => {
    expect(moveCell({ row: 1, col: 2 }, 'rowStart', dims)).toEqual({ row: 1, col: 0 });
    expect(moveCell({ row: 1, col: 2 }, 'rowEnd', dims)).toEqual({ row: 1, col: 3 });
    expect(moveCell({ row: 1, col: 2 }, 'first', dims)).toEqual({ row: 0, col: 0 });
    expect(moveCell({ row: 1, col: 2 }, 'last', dims)).toEqual({ row: 2, col: 3 });
  });

  it('pages by PAGE_ROWS rows, clamped', () => {
    const tall = { rows: 25, cols: 2 };
    expect(moveCell({ row: 3, col: 1 }, 'pageDown', tall)).toEqual({ row: 3 + PAGE_ROWS, col: 1 });
    expect(moveCell({ row: 20, col: 1 }, 'pageDown', tall)).toEqual({ row: 24, col: 1 });
    expect(moveCell({ row: 3, col: 1 }, 'pageUp', tall)).toEqual({ row: 0, col: 1 });
  });

  it('clamps a stale position after rows were deleted, and has nowhere to go in an empty grid', () => {
    expect(moveCell({ row: 9, col: 9 }, 'up', dims)).toEqual({ row: 1, col: 3 });
    expect(moveCell({ row: 0, col: 0 }, 'down', { rows: 0, cols: 4 })).toBeNull();
  });
});

describe('navKey', () => {
  const k = (key: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) =>
    navKey({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });
  it('maps keys to moves', () => {
    expect(k('ArrowDown')).toBe('down');
    expect(k('Tab')).toBe('next');
    expect(k('Tab', { shiftKey: true })).toBe('prev');
    expect(k('Home', { ctrlKey: true })).toBe('first');
    expect(k('End')).toBe('rowEnd');
    expect(k('a')).toBeUndefined();
    // Alt+arrows move rows, not focus.
    expect(k('ArrowUp', { altKey: true })).toBeUndefined();
  });
});
