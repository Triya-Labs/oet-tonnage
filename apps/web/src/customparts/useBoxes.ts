// Moving between the boxes of a sheet, pasting a block over them and putting a tapped size into the one in use. Boxes are
// `input[data-box]`; the ones inside the same `[data-row]` are one line.
import { useCallback, useRef, type RefObject } from 'react';
import type { BoxHandle } from './context';

export function useBoxes(root: RefObject<HTMLElement | null>) {
  const boxes = useRef(new Map<HTMLInputElement, BoxHandle>());
  const active = useRef<HTMLInputElement>(null);
  const register = useCallback((el: HTMLInputElement, handle: BoxHandle | undefined) => {
    if (handle) boxes.current.set(el, handle);
    else boxes.current.delete(el);
  }, []);
  /** Boxes in reading order, by the line they are on. */
  const grid = () => {
    const lines = new Map<Element, HTMLInputElement[]>();
    for (const el of root.current?.querySelectorAll<HTMLInputElement>('input[data-box]') ?? []) {
      const line = el.closest('[data-row]');
      if (!line) continue;
      const list = lines.get(line) ?? [];
      list.push(el);
      lines.set(line, list);
    }
    return [...lines.values()];
  };
  const place = (lines: HTMLInputElement[][], el: HTMLInputElement) => {
    const row = lines.findIndex((l) => l.includes(el));
    return { row, col: row < 0 ? -1 : lines[row]!.indexOf(el) };
  };
  const go = (el: HTMLInputElement | undefined) => {
    el?.focus();
    el?.select();
  };
  const move = (el: HTMLInputElement, down: number) => {
    const lines = grid();
    const { row, col } = place(lines, el);
    if (row < 0) return;
    if (down === 0) return go(lines[row]![col + 1] ?? lines[row + 1]?.[0]);
    const line = lines[row + down];
    if (line) go(line[Math.min(col, line.length - 1)]);
  };
  const pasteBlock = (el: HTMLInputElement, text: string) => {
    const lines = grid();
    const { row, col } = place(lines, el);
    text.split(/\r?\n/).forEach((line, i) =>
      line.split('\t').forEach((cell, j) => {
        const target = row < 0 ? undefined : lines[row + i]?.[col + j];
        if (target && cell.trim() !== '') boxes.current.get(target)?.paste(cell);
      }),
    );
  };
  const insert = (label: string) => {
    const el = active.current && boxes.current.has(active.current) ? active.current : undefined;
    // A steel section or a quantity of the part on the vessel takes no formula; the text then says so itself.
    if (el) boxes.current.get(el)!.insert(label);
  };
  const activate = (el: HTMLInputElement) => {
    active.current = el;
  };
  return { register, activate, move, pasteBlock, insert, go };
}
