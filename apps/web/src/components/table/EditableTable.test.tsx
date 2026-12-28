import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditableTable, type TableChange } from './EditableTable';
import { blankNozzle, sampleColumns, sampleIds, sampleNozzles, type SampleNozzle } from './sample';

const columns = sampleColumns('metric');
const col = (id: string) => columns.findIndex((c) => c.id === id);

/** Controlled host, as the workbench store will be: records every change. */
function setup(initial: SampleNozzle[] = sampleNozzles(), opts: { inDialog?: boolean } = {}) {
  const changes: TableChange[] = [];
  let current = initial;
  const nextId = sampleIds('new');
  function Host() {
    const [rows, setRows] = useState(initial);
    return (
      <EditableTable<SampleNozzle>
        label="Nozzles"
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        createRow={() => blankNozzle(nextId())}
        duplicateRow={(r) => ({ ...r, id: nextId() })}
        onChange={(next, change) => {
          current = next;
          changes.push(change);
          setRows(next);
        }}
      />
    );
  }
  render(
    opts.inDialog ? (
      <dialog open aria-label="Part editor">
        <Host />
      </dialog>
    ) : (
      <Host />
    ),
  );
  const grid = screen.getByRole('grid', { name: 'Nozzles' });
  const cell = (row: number, column: string) =>
    grid.querySelector<HTMLElement>(`[data-cell="${row}:${col(column)}"]`)!;
  const focus = (row: number, column: string) => {
    fireEvent.mouseDown(cell(row, column), { button: 0 });
    return cell(row, column);
  };
  const key = (k: string, init: Partial<KeyboardEventInit> = {}) =>
    fireEvent.keyDown(document.activeElement ?? grid, { key: k, ...init });
  const type = (text: string) => {
    const input = document.activeElement as HTMLInputElement;
    fireEvent.change(input, { target: { value: text } });
  };
  const paste = (text: string, target: Element = document.activeElement ?? grid) =>
    fireEvent.paste(target, { clipboardData: { getData: () => text } });
  return { grid, cell, focus, key, type, paste, changes, rows: () => current };
}

afterEach(cleanup);

describe('EditableTable rendering', () => {
  it('renders a labelled grid with units in the headers and display text in the cells', () => {
    const { grid, cell } = setup();
    const headers = within(grid)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers.slice(0, 3)).toEqual(['Mark', 'Qty', 'NPS']);
    expect(headers[col('projection')]).toBe('Projectionmm');
    expect(cell(0, 'mark').textContent).toBe('N1');
    expect(cell(1, 'projection').textContent).toBe('150');
    // 250 mm ÷ 25.4 = 9.843 in → 9 7/8; the basis is in the cell's tooltip.
    expect(cell(2, 'projectionIn').textContent).toContain('9 7/8');
    expect(cell(2, 'projectionIn').getAttribute('aria-readonly')).toBe('true');
    expect(screen.getByText('3 rows')).toBeTruthy();
  });

  it('makes exactly one cell tabbable so Tab enters the grid once', () => {
    const { grid } = setup();
    expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('shows an empty state with an action when there are no rows', () => {
    setup([]);
    expect(screen.getByText(/No rows yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(screen.getByText('1 row')).toBeTruthy();
  });
});

describe('keyboard', () => {
  it('moves with arrows and Tab, wrapping rows', () => {
    const { focus, key, cell } = setup();
    focus(0, 'mark');
    key('ArrowRight');
    expect(document.activeElement).toBe(cell(0, 'qty'));
    key('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 'qty'));
    key('End');
    key('Tab');
    expect(document.activeElement).toBe(cell(2, 'mark'));
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(cell(1, 'projectionIn'));
  });

  it('Enter edits, Enter commits and moves down; Esc cancels', () => {
    const s = setup();
    s.focus(0, 'projection');
    s.key('Enter');
    const input = screen.getByRole('textbox', { name: 'Projection' }) as HTMLInputElement;
    expect(input.value).toBe('200');
    s.type('10 in');
    s.key('Enter');
    // 10 in × 25.4 = 254 mm
    expect(s.rows()[0]!.projection).toBe(254);
    expect(s.changes).toEqual([{ type: 'edit', rowId: 'n-a', columnId: 'projection' }]);
    expect(document.activeElement).toBe(s.cell(1, 'projection'));

    s.key('Enter');
    s.type('999');
    s.key('Escape');
    expect(s.rows()[1]!.projection).toBe(150);
    expect(document.activeElement).toBe(s.cell(1, 'projection'));
  });

  it('typing over a cell replaces it, and arrows then commit and move', () => {
    const s = setup();
    s.focus(0, 'mark');
    s.key('X');
    const input = screen.getByRole('textbox', { name: 'Mark' }) as HTMLInputElement;
    expect(input.value).toBe('X');
    s.type('N10');
    s.key('ArrowRight');
    expect(s.rows()[0]!.mark).toBe('N10');
    expect(document.activeElement).toBe(s.cell(0, 'qty'));
  });

  it('keeps the editor open with the message when the text does not parse', () => {
    const s = setup();
    s.focus(0, 'qty');
    s.key('Enter');
    s.type('two');
    s.key('Enter');
    const input = screen.getByRole('textbox', { name: 'Qty' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toContain(
      '"two" is not a whole number',
    );
    expect(s.changes).toEqual([]);
  });

  it('type-ahead select picks the highlighted option with Enter', () => {
    const s = setup();
    s.focus(0, 'type');
    s.key('l');
    const box = screen.getByRole('combobox', { name: 'Type' });
    // Prefix matches (LWN, LJ) first, then options whose alias contains "l" (weld neck, slip on).
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['LWN', 'LJ', 'WN', 'SO']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(s.rows()[0]!.type).toBe('LJ');
  });

  it('suggestions: a picked line gives its value, typed text stays allowed', () => {
    let rows = [{ id: 'a', section: 'ISMC 100' }];
    const options = ['ISMB 100', 'ISMC 100', 'ISMC 125', 'SHS 50X50X4'].map((value) => ({
      value,
      label: value,
      detail: '9 kg/m',
    }));
    function Host() {
      const [now, setNow] = useState(rows);
      return (
        <EditableTable<(typeof rows)[number]>
          label="Steel"
          columns={[
            {
              id: 'section',
              header: 'Section',
              kind: 'text',
              suggestions: options,
              get: (r) => r.section,
              set: (r, v) => ({ ...r, section: String(v ?? '') }),
            },
          ]}
          rows={now}
          getRowId={(r) => r.id}
          onChange={(next) => {
            rows = next;
            setNow(next);
          }}
        />
      );
    }
    render(<Host />);
    const cell = () => screen.getByRole('grid').querySelector<HTMLElement>('[data-cell="0:0"]')!;
    const start = () => {
      fireEvent.mouseDown(cell(), { button: 0 });
      fireEvent.keyDown(cell(), { key: 'Enter' });
      return screen.getByRole('combobox', { name: 'Section' });
    };
    const lines = () => screen.queryAllByRole('option').map((o) => o.textContent);
    // Opened on a value: the others of its kind, nothing picked yet.
    let box = start();
    expect(lines()).toEqual(['ISMC 1009 kg/m', 'ISMC 1259 kg/m']);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(rows[0]!.section).toBe('ISMC 100');
    // Arrow down, then Enter.
    box = start();
    fireEvent.change(box, { target: { value: 'shs' } });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(rows[0]!.section).toBe('SHS 50X50X4');
    // Text that is on no line.
    box = start();
    fireEvent.change(box, { target: { value: 'ISMC 1' } });
    expect(lines()).toHaveLength(2);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(rows[0]!.section).toBe('ISMC 1');
  });

  it('toggles checkboxes with Space, and clears a cell with Delete', () => {
    const s = setup();
    s.focus(0, 'blind');
    s.key(' ');
    expect(s.rows()[0]!.blind).toBe(true);
    s.focus(0, 'projection');
    s.key('Delete');
    expect(s.rows()[0]!.projection).toBeNull();
  });

  it('Ctrl+Enter adds a row below and focuses its first cell; Ctrl+D duplicates', () => {
    const s = setup();
    s.focus(0, 'nps');
    s.key('Enter', { ctrlKey: true });
    expect(s.rows().map((r) => r.id)).toEqual(['n-a', 'new-0001', 'n-b', 'n-c']);
    expect(document.activeElement).toBe(s.cell(1, 'mark'));
    s.focus(2, 'nps');
    s.key('d', { ctrlKey: true });
    expect(s.rows()[3]).toMatchObject({ id: 'new-0002', mark: 'N2', nps: '3' });
    expect(s.changes.map((c) => c.type)).toEqual(['insert', 'duplicate']);
    expect(document.activeElement).toBe(s.cell(3, 'nps'));
  });

  it('Alt+arrows move a row and Ctrl+Delete deletes it', () => {
    const s = setup();
    s.focus(0, 'mark');
    s.key('ArrowDown', { altKey: true });
    expect(s.rows().map((r) => r.mark)).toEqual(['N2', 'N1', 'M1']);
    expect(document.activeElement).toBe(s.cell(1, 'mark'));
    s.key('Delete', { ctrlKey: true });
    expect(s.rows().map((r) => r.mark)).toEqual(['N2', 'M1']);
    expect(s.changes.map((c) => c.type)).toEqual(['move', 'delete']);
    expect(document.activeElement).toBe(s.cell(1, 'mark'));
  });
});

describe('validation', () => {
  it('marks invalid cells and counts errors in the status strip', () => {
    const s = setup();
    s.focus(1, 'mark');
    s.key('Enter');
    s.type('N1');
    s.key('Enter');
    const bad = s.cell(1, 'mark');
    expect(bad.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(bad.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Mark N1 is used by another row',
    );
    // Both rows named N1 are flagged.
    expect(screen.getByText(/2 errors/)).toBeTruthy();
  });

  it('shows the basis of a computed cell when it has focus', () => {
    const s = setup();
    s.focus(0, 'projectionIn');
    expect(
      screen.getByText('Basis: 200 mm ÷ 25.4 mm/in, rounded to 1/8 in', { selector: '[aria-live]' }),
    ).toBeTruthy();
    s.key('Enter');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('row actions', () => {
  it('duplicate, move and delete buttons act on their row; delete has a text label', () => {
    const s = setup();
    const row1 = s.cell(1, 'mark').closest('tr')!;
    fireEvent.click(within(row1).getByRole('button', { name: 'Duplicate row (Ctrl+D)' }));
    expect(s.rows().map((r) => r.mark)).toEqual(['N1', 'N2', 'N2', 'M1']);
    fireEvent.click(
      within(s.cell(0, 'mark').closest('tr')!).getByRole('button', { name: 'Move row down (Alt+Down)' }),
    );
    expect(s.rows().map((r) => r.mark)).toEqual(['N2', 'N1', 'N2', 'M1']);
    const del = within(s.cell(3, 'mark').closest('tr')!).getByRole('button', { name: 'Delete' });
    fireEvent.click(del);
    expect(s.rows().map((r) => r.mark)).toEqual(['N2', 'N1', 'N2']);
  });
});

describe('clipboard', () => {
  it('pastes a single value into the focused cell', () => {
    const s = setup();
    s.focus(2, 'nps');
    s.paste('8"\r\n');
    expect(s.rows()[2]!.nps).toBe('8');
  });

  it('mounts the mapping dialog inside a modal <dialog> that holds the table, so it can be clicked', () => {
    const s = setup(sampleNozzles(), { inDialog: true });
    s.focus(1, 'mark');
    s.paste('Mark\tSize\r\nN7\t10\r\n');
    const mapping = screen.getByRole('dialog', { name: 'Map pasted columns' });
    expect(mapping.closest('dialog')).toBe(screen.getByRole('dialog', { name: 'Part editor' }));
    fireEvent.click(within(mapping).getByRole('button', { name: 'Paste rows' }));
    expect(s.rows()[1]!.mark).toBe('N7');
    cleanup();
    // Outside a dialog it stays on the page body.
    const t = setup();
    t.focus(1, 'mark');
    t.paste('Mark\tSize\r\nN7\t10\r\n');
    expect(screen.getByRole('dialog', { name: 'Map pasted columns' }).parentElement?.parentElement).toBe(
      document.body,
    );
  });

  it('asks for a column mapping on the first block paste, then reuses it', () => {
    const s = setup();
    s.focus(1, 'mark');
    s.paste('Mark\tSize\tProjection (mm)\r\nN7\t10\t300\r\nN8\t12\t320\r\n');
    const dialog = screen.getByRole('dialog', { name: 'Map pasted columns' });
    expect(within(dialog).getByText('2 rows and 3 columns on the clipboard.')).toBeTruthy();
    expect(
      (within(dialog).getByRole('checkbox', { name: 'First row is a header' }) as HTMLInputElement).checked,
    ).toBe(true);
    const selects = within(dialog).getAllByRole('combobox') as HTMLSelectElement[];
    expect(selects.map((x) => x.value)).toEqual(['mark', 'nps', 'projection']);
    expect(
      (within(dialog).getByRole('radio', { name: /Overwrite from row 2/ }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Paste rows' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.rows().map((r) => [r.mark, r.nps, r.projection])).toEqual([
      ['N1', '6', 200],
      ['N7', '10', 300],
      ['N8', '12', 320],
    ]);
    expect(s.changes).toEqual([{ type: 'paste', rowIds: ['n-b', 'n-c'] }]);
    expect(screen.getByText(/Pasted 2 rows\./)).toBeTruthy();

    // Same shape again: no dialog, the saved mapping is used.
    s.focus(2, 'mark');
    s.paste('Mark\tSize\tProjection (mm)\r\nN9\t14\t340\r\n');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.rows()[2]).toMatchObject({ mark: 'N9', nps: '14', projection: 340 });
    expect(screen.getByText(/Used the saved column mapping/)).toBeTruthy();
  });

  it('lets the user remap or skip columns, and refuses two columns into one', () => {
    const s = setup();
    s.focus(0, 'mark');
    s.paste('A1\t6\r\nA2\t8\r\n');
    const dialog = screen.getByRole('dialog');
    const [first, second] = within(dialog).getAllByRole('combobox') as HTMLSelectElement[];
    expect([first!.value, second!.value]).toEqual(['mark', 'qty']);
    fireEvent.change(second!, { target: { value: 'mark' } });
    expect(within(dialog).getByRole('alert').textContent).toContain('Two pasted columns go to Mark');
    expect((within(dialog).getByRole('button', { name: 'Paste rows' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(second!, { target: { value: 'nps' } });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Add as new rows at the end' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Paste rows' }));
    expect(s.rows().map((r) => [r.mark, r.nps])).toEqual([
      ['N1', '6'],
      ['N2', '3'],
      ['M1', '24'],
      ['A1', '6'],
      ['A2', '8'],
    ]);
  });

  it('reports cells it could not read, with their Excel line', () => {
    const s = setup();
    s.focus(0, 'mark');
    s.paste('N1\tlots\r\n');
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Paste rows' }));
    expect(screen.getByText(/Cells not understood: 1/)).toBeTruthy();
    expect(screen.getByText('Line 1, Qty: "lots" is not a whole number')).toBeTruthy();
    expect(s.rows()[0]!.qty).toBe(1);
  });

  it('cancels the dialog with Escape and changes nothing', () => {
    const s = setup();
    s.focus(0, 'mark');
    s.paste('a\tb\r\n');
    act(() => {
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.changes).toEqual([]);
  });

  it('copies the focused cell as text', () => {
    const s = setup();
    const target = s.focus(1, 'projection');
    let copied = '';
    fireEvent.copy(target, {
      clipboardData: {
        setData: (_: string, v: string) => {
          copied = v;
        },
      },
    });
    expect(copied).toBe('150');
  });
});

describe('row tone (diff views)', () => {
  it('marks rows with the tone the caller gives, and leaves the others plain', () => {
    const rows = sampleNozzles();
    render(
      <EditableTable<SampleNozzle>
        label="Changes"
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        rowTone={(r) => (r.id === rows[0]!.id ? 'added' : r.id === rows[1]!.id ? 'removed' : undefined)}
      />,
    );
    const body = screen.getByRole('grid', { name: 'Changes' }).querySelectorAll('tbody tr');
    expect(body[0]!.getAttribute('data-tone')).toBe('added');
    expect(body[1]!.getAttribute('data-tone')).toBe('removed');
    expect(body[2]!.getAttribute('data-tone')).toBeNull();
  });
});

describe('read-only grid (no onChange)', () => {
  function setupReadOnly() {
    render(
      <EditableTable<SampleNozzle>
        label="Revisions"
        columns={columns}
        rows={sampleNozzles()}
        getRowId={(r) => r.id}
      />,
    );
    const grid = screen.getByRole('grid', { name: 'Revisions' });
    const cell = (row: number, column: string) =>
      grid.querySelector<HTMLElement>(`[data-cell="${row}:${col(column)}"]`)!;
    return { grid, cell };
  }

  it('has no row actions, ignores row keys and paste, but still navigates', () => {
    const { grid, cell } = setupReadOnly();
    expect(grid.getAttribute('aria-readonly')).toBe('true');
    expect(within(grid).queryByRole('button', { name: /delete/i })).toBeNull();
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(columns.length);
    fireEvent.mouseDown(cell(0, 'mark'), { button: 0 });
    for (const init of [
      { key: 'Delete', ctrlKey: true },
      { key: 'ArrowDown', altKey: true },
      { key: 'd', ctrlKey: true },
      { key: 'Enter', ctrlKey: true },
    ])
      fireEvent.keyDown(document.activeElement!, init);
    fireEvent.paste(document.activeElement!, { clipboardData: { getData: () => 'a\tb\nc\td' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cell(0, 'mark').textContent).toBe('N1');
    expect(screen.getByText('3 rows')).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cell(1, 'mark'));
  });
});

describe('EditableTable with fixedRows', () => {
  function Fixed({ onChange }: { onChange: (rows: SampleNozzle[], change: TableChange) => void }) {
    return (
      <EditableTable<SampleNozzle>
        label="Fixed"
        columns={columns}
        rows={sampleNozzles()}
        getRowId={(r) => r.id}
        onChange={onChange}
        fixedRows
      />
    );
  }

  it('has no move buttons, offers Reset instead of Delete, and keeps the row and focus', () => {
    const changes: TableChange[] = [];
    render(<Fixed onChange={(_rows, change) => changes.push(change)} />);
    const grid = screen.getByRole('grid', { name: 'Fixed' });
    expect(within(grid).queryAllByRole('button', { name: 'Move row up' })).toHaveLength(0);
    expect(within(grid).queryAllByRole('button', { name: 'Delete' })).toHaveLength(0);
    const first = grid.querySelector<HTMLElement>(`[data-cell="0:${col('mark')}"]`)!;
    fireEvent.mouseDown(first, { button: 0 });
    fireEvent.keyDown(document.activeElement ?? grid, { key: 'ArrowUp', altKey: true });
    expect(changes).toEqual([]);
    fireEvent.keyDown(document.activeElement ?? grid, { key: 'Delete', ctrlKey: true });
    expect(changes).toEqual([{ type: 'delete', rowId: 'n-a' }]);
    expect(screen.getByText('The row uses the project values again.')).toBeTruthy();
    expect(within(grid).getAllByRole('row')).toHaveLength(4); // header + 3 rows, the row is still there
  });

  it('a paste past the last row fills the rows and ignores the rest', () => {
    const changes: TableChange[] = [];
    render(<Fixed onChange={(_rows, change) => changes.push(change)} />);
    const grid = screen.getByRole('grid', { name: 'Fixed' });
    fireEvent.mouseDown(grid.querySelector<HTMLElement>(`[data-cell="2:${col('mark')}"]`)!, { button: 0 });
    fireEvent.paste(document.activeElement ?? grid, { clipboardData: { getData: () => 'A\nB\nC\n' } });
    const dialog = screen.getByRole('dialog', { name: 'Map pasted columns' });
    expect(within(dialog).queryByRole('radio', { name: 'Add as new rows at the end' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Paste rows' }));
    expect(changes).toEqual([{ type: 'paste', rowIds: ['n-c'] }]);
  });
});

describe('ruled schedule (ADR-0100, M8 R3)', () => {
  it('marks the table as a schedule at the default 30 px density', () => {
    const { grid } = setup();
    const root = grid.closest('[data-schedule]');
    expect(root).not.toBeNull();
    expect(root!.getAttribute('data-density')).toBe('default');
  });

  it('puts the unit on its own line under a head and keeps the label alone in the first', () => {
    const { grid } = setup();
    const head = grid.querySelector<HTMLElement>('thead th[aria-colindex="7"]')!;
    expect(head.children).toHaveLength(2);
    expect(head.children[0]!.textContent).toBe('Projection');
    expect(head.children[1]!.textContent).toBe('mm');
    // A column without a unit has the label line only.
    expect(grid.querySelector('thead th[aria-colindex="1"]')!.children).toHaveLength(1);
  });

  it('flags the dash of a not-applicable value and no other text', () => {
    const { grid } = setup([{ ...sampleNozzles()[0]!, projection: null }, sampleNozzles()[1]!]);
    const dashes = grid.querySelectorAll('[data-empty]');
    expect(dashes.length).toBeGreaterThan(0);
    for (const d of dashes) expect(d.textContent).toBe('—');
  });

  it('honours the dense and comfortable densities', () => {
    cleanup();
    for (const density of ['dense', 'comfortable'] as const) {
      const { container, unmount } = render(
        <EditableTable<SampleNozzle>
          label={`Nozzles ${density}`}
          columns={columns}
          rows={sampleNozzles()}
          getRowId={(r) => r.id}
          density={density}
        />,
      );
      expect(container.querySelector('[data-schedule]')!.getAttribute('data-density')).toBe(density);
      unmount();
    }
  });
});
