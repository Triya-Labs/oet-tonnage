import { memo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { COLS, makeRows, settle } from './data.js';

let api;
const Row = memo(function Row({ row, i, onEdit }) {
  return (
    <tr>{COLS.map((c) => <td key={c}><input value={row[c]} onChange={(e) => onEdit(i, c, e.target.value)} /></td>)}</tr>
  );
});
function Grid() {
  const [rows, setRows] = useState(() => makeRows(0));
  const onEdit = (i, c, v) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, [c]: v } : r)));
  api = { edit: (i, c, v) => onEdit(i, c, v), paste: (seed) => setRows(makeRows(seed)) };
  return (
    <table><thead><tr>{COLS.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <Row key={i} row={r} i={i} onEdit={onEdit} />)}</tbody></table>
  );
}
const root = createRoot(document.getElementById('app'));
window.bench = {
  mount() { const t = performance.now(); flushSync(() => root.render(<Grid />)); settle(); return performance.now() - t; },
  edit(n) { const t = performance.now(); flushSync(() => api.edit(n % 300, 'proj', `v${n}`)); settle(); return performance.now() - t; },
  paste(n) { const t = performance.now(); flushSync(() => api.paste(n + 1)); settle(); return performance.now() - t; },
};
