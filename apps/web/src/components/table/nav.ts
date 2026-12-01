// Keyboard movement over the grid (UI-DESIGN §4): arrows, Tab/Shift-Tab with row wrap, Home/End,
// Ctrl+Home/End, PageUp/PageDown. Pure, so the rules are tested without a DOM.

export interface CellPos {
  row: number;
  col: number;
}

export type Move =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'next'
  | 'prev'
  | 'rowStart'
  | 'rowEnd'
  | 'first'
  | 'last'
  | 'pageUp'
  | 'pageDown';

export const PAGE_ROWS = 10;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Where focus goes. `null` means it leaves the grid: Tab past the last cell or Shift-Tab before the
 * first, so keyboard users are never trapped in a table.
 */
export function moveCell(pos: CellPos, move: Move, dims: { rows: number; cols: number }): CellPos | null {
  const lastRow = dims.rows - 1;
  const lastCol = dims.cols - 1;
  if (dims.rows === 0 || dims.cols === 0) return null;
  const { row, col } = { row: clamp(pos.row, 0, lastRow), col: clamp(pos.col, 0, lastCol) };
  switch (move) {
    case 'up':
      return { row: Math.max(0, row - 1), col };
    case 'down':
      return { row: Math.min(lastRow, row + 1), col };
    case 'left':
      return { row, col: Math.max(0, col - 1) };
    case 'right':
      return { row, col: Math.min(lastCol, col + 1) };
    case 'next':
      if (col < lastCol) return { row, col: col + 1 };
      return row < lastRow ? { row: row + 1, col: 0 } : null;
    case 'prev':
      if (col > 0) return { row, col: col - 1 };
      return row > 0 ? { row: row - 1, col: lastCol } : null;
    case 'rowStart':
      return { row, col: 0 };
    case 'rowEnd':
      return { row, col: lastCol };
    case 'first':
      return { row: 0, col: 0 };
    case 'last':
      return { row: lastRow, col: lastCol };
    case 'pageUp':
      return { row: Math.max(0, row - PAGE_ROWS), col };
    case 'pageDown':
      return { row: Math.min(lastRow, row + PAGE_ROWS), col };
  }
}

/** The navigation key a keydown means when no editor is open, or undefined. */
export function navKey(e: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): Move | undefined {
  const mod = e.ctrlKey || e.metaKey;
  if (e.altKey) return undefined;
  switch (e.key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'Tab':
      return e.shiftKey ? 'prev' : 'next';
    case 'Home':
      return mod ? 'first' : 'rowStart';
    case 'End':
      return mod ? 'last' : 'rowEnd';
    case 'PageUp':
      return 'pageUp';
    case 'PageDown':
      return 'pageDown';
    default:
      return undefined;
  }
}
