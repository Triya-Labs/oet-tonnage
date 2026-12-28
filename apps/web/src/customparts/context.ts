// What the pieces of the custom part sheet share: the part, the sizes a formula can use, the boxes on screen (to put a
// tapped size in, to move between them and to paste a block) and the way to change the part.
import type {
  BindingValues,
  DatasetIndex,
  MaterialSpec,
  Part,
  PartEvaluation,
  Primitive,
  PrimitiveResult,
  UnitSystem,
} from '@oet/tonnage-core';
import { createContext, useContext } from 'react';
import type { NamedSize } from './sheet';

export interface BoxHandle {
  el: HTMLInputElement;
  /** Puts the name of a size where the caret is. */
  insert: (label: string) => void;
  /** Takes text from a pasted block. */
  paste: (text: string) => void;
}

export interface SheetContext {
  part: Part;
  units: UnitSystem;
  bindings: BindingValues;
  names: readonly NamedSize[];
  evaluation: PartEvaluation | undefined;
  /** The expanded pieces and their results by the piece they came from. */
  results: ReadonlyMap<string, { primitives: readonly Primitive[]; results: readonly PrimitiveResult[] }>;
  datasets: DatasetIndex | undefined;
  specs: readonly MaterialSpec[];
  sectionListId: string;
  edit: (recipe: (part: Part) => Part, key?: string) => void;
  register: (el: HTMLInputElement, handle: BoxHandle | undefined) => void;
  activate: (el: HTMLInputElement) => void;
  /** Moves to the next box, or `rows` rows down in the same place. */
  move: (el: HTMLInputElement, rows: number) => void;
  /** Spreads a block copied from a spreadsheet over the boxes from this one on. */
  pasteBlock: (el: HTMLInputElement, text: string) => void;
  selected: string | undefined;
  select: (id: string) => void;
}

export const Sheet = createContext<SheetContext | null>(null);

export function useSheet(): SheetContext {
  const c = useContext(Sheet);
  if (!c) throw new Error('outside the custom part sheet');
  return c;
}
