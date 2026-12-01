import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { tableFeatures, useTable } from '@tanstack/react-table';
import { COLS, makeRows, settle } from './data.js';

const features = tableFeatures({});
let api;
function Grid() {
  const [rows, setRows] = useState(() => makeRows(0));
  const onEdit = (i, c, v) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, [c]: v } : r)));
  api = { edit: onEdit, paste: (seed) => setRows(makeRows(seed)) };
  const [columns] = useState(() =>
    COLS.map((c) => ({ id: c, accessorKey: c, header: c })),
  );
  const table = useTable({ features, columns, data: rows });
  return (
    <table>
      <thead>{table.getHeaderGroups().map((hg) => <tr key={hg.id}>{hg.headers.map((h) => <th key={h.id}>{h.column.id}</th>)}</tr>)}</thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getAllCells().map((cell) => (
              <td key={cell.id}><input value={cell.getValue()} onChange={(e) => onEdit(row.index, cell.column.id, e.target.value)} /></td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const root = createRoot(document.getElementById('app'));
window.bench = {
  mount() { const t = performance.now(); flushSync(() => root.render(<Grid />)); settle(); return performance.now() - t; },
  edit(n) { const t = performance.now(); flushSync(() => api.edit(n % 300, 'proj', `v${n}`)); settle(); return performance.now() - t; },
  paste(n) { const t = performance.now(); flushSync(() => api.paste(n + 1)); settle(); return performance.now() - t; },
};
