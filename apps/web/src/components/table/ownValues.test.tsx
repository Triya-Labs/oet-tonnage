// Columns that know which values are the user's own, and tables where only some rows can be deleted (the data book).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Column } from './columns';
import { EditableTable, type TableChange } from './EditableTable';

interface Row {
  id: string;
  size: string;
  kg: number | null;
  builtin?: number;
}

const columns: Column<Row>[] = [
  {
    kind: 'text',
    id: 'size',
    header: 'Size',
    get: (r) => r.size,
    set: (r, v) => ({ ...r, size: String(v ?? '') }),
    editable: (r) => r.builtin === undefined,
  },
  {
    kind: 'number',
    id: 'kg',
    header: 'Weight',
    get: (r) => r.kg,
    // Emptying a built-in value puts it back.
    set: (r, v) => ({ ...r, kg: typeof v === 'number' ? v : (r.builtin ?? null) }),
    own: (r) => (r.builtin === undefined ? {} : r.kg !== r.builtin ? { was: String(r.builtin) } : undefined),
  },
];

function setup() {
  const changes: TableChange[] = [];
  let rows: Row[] = [
    { id: 'a', size: '2"', kg: 3, builtin: 2.7 },
    { id: 'b', size: '3"', kg: 5.2, builtin: 5.2 },
    { id: 'c', size: '3-1/4"', kg: 6 },
  ];
  function Host() {
    const [now, setNow] = useState(rows);
    return (
      <EditableTable<Row>
        label="Flanges"
        columns={columns}
        rows={now}
        getRowId={(r) => r.id}
        rowAction={(r) => (r.builtin === undefined ? 'delete' : r.kg !== r.builtin ? 'reset' : undefined)}
        onChange={(next, change) => {
          rows = next;
          changes.push(change);
          setNow(next);
        }}
      />
    );
  }
  render(<Host />);
  const grid = screen.getByRole('grid', { name: 'Flanges' });
  const cell = (r: number, c: number) => grid.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)!;
  return { grid, cell, changes, rows: () => rows };
}

afterEach(cleanup);

describe('own values in a table', () => {
  it('marks the user’s own cells and shows what the value was', () => {
    const { cell } = setup();
    expect(cell(0, 1).hasAttribute('data-own')).toBe(true);
    expect(cell(0, 1).textContent).toContain('was 2.7');
    expect(cell(1, 1).hasAttribute('data-own')).toBe(false);
    // A row of the user's own has no built-in value to name.
    expect(cell(2, 1).hasAttribute('data-own')).toBe(true);
    expect(cell(2, 1).textContent).not.toContain('was');
  });

  it('puts one value back with the button in the cell', () => {
    const { cell, rows } = setup();
    fireEvent.click(cell(0, 1).querySelector('button')!);
    expect(rows()[0]!.kg).toBe(2.7);
    expect(cell(0, 1).textContent).toBe('2.7');
  });

  it('gives a row the one action that fits it', () => {
    const { grid } = setup();
    const actions = [...grid.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('button')]
        .map((b) => b.textContent!.trim())
        .filter((x) => !x.startsWith('was')),
    );
    expect(actions).toEqual([['Reset'], [], ['Delete']]);
  });

  it('refuses typing in a cell its row does not let change', () => {
    const { cell, changes } = setup();
    expect(cell(0, 0).getAttribute('aria-readonly')).toBe('true');
    expect(cell(2, 0).getAttribute('aria-readonly')).not.toBe('true');
    fireEvent.mouseDown(cell(0, 0), { button: 0 });
    fireEvent.keyDown(document.activeElement!, { key: 'Delete' });
    expect(changes).toEqual([]);
  });
});
