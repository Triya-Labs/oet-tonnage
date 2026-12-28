import { describe, expect, it } from 'vitest';
import { checkboxColumn, layOut, textColumn, type Column } from './columns';
import { idle } from './shownColumns';

interface Item {
  kind: 'tray' | 'packing';
  spacing: string | null;
  note: string | null;
  blind: boolean;
}
const item = (patch: Partial<Item> = {}): Item => ({
  kind: 'tray',
  spacing: null,
  note: null,
  blind: false,
  ...patch,
});
const [kind, spacing, note, blind] = layOut<Item>(
  [
    textColumn<Item>({ id: 'kind', field: 'kind', header: 'Kind' }),
    textColumn<Item>({
      id: 'spacing',
      field: 'spacing',
      header: 'Spacing',
      validate: (v, row) => (row.kind === 'packing' && v !== null ? 'Not for packing.' : undefined),
    }),
    textColumn<Item>({ id: 'note', field: 'note', header: 'Note' }),
    checkboxColumn<Item>({ id: 'blind', field: 'blind', header: 'Blind' }),
  ],
  { used: { spacing: (row) => row.kind === 'tray' }, optional: ['note', 'blind'] },
) as [Column<Item>, Column<Item>, Column<Item>, Column<Item>];

describe('which columns say nothing', () => {
  it('a column without a rule always shows', () => {
    expect(idle(kind, [])).toBe(false);
    expect(idle(kind, [item()])).toBe(false);
  });

  it('a column of another kind of item goes; one a row could use stays, empty as it is', () => {
    expect(idle(spacing, [item({ kind: 'packing' })])).toBe(true);
    expect(idle(spacing, [item({ kind: 'packing' }), item()])).toBe(false);
  });

  it('a value that is wrong for the row keeps its column, with its message', () => {
    expect(idle(spacing, [item({ kind: 'packing', spacing: '450' })])).toBe(false);
  });

  it('an optional column shows with the first value or tick', () => {
    expect(idle(note, [item(), item()])).toBe(true);
    expect(idle(note, [item(), item({ note: 'x' })])).toBe(false);
    expect(idle(blind, [item()])).toBe(true);
    expect(idle(blind, [item({ blind: true })])).toBe(false);
  });
});
