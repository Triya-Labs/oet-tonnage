// Clipboard text as a grid (ADR-0030). Excel, LibreOffice and Google Sheets put a copied range on
// the clipboard as tab-separated text: rows end in CRLF (or LF), and a cell that holds a tab, a line
// break or a double quote is wrapped in double quotes with inner quotes doubled.

/**
 * Splits clipboard text into rows of cells. A trailing line break (Excel always adds one) does not
 * make an empty last row; ragged rows are padded with empty cells to the widest row.
 */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let cellStart = true;
  while (i < text.length) {
    const ch = text[i]!;
    if (cellStart && ch === '"') {
      // Quoted cell: runs to the closing quote; "" is a literal quote.
      let j = i + 1;
      let quoted = '';
      let closed = false;
      while (j < text.length) {
        const c = text[j]!;
        if (c === '"') {
          if (text[j + 1] === '"') {
            quoted += '"';
            j += 2;
            continue;
          }
          closed = true;
          j += 1;
          break;
        }
        quoted += c;
        j += 1;
      }
      const next = text[j];
      if (closed && (next === undefined || next === '\t' || next === '\r' || next === '\n')) {
        cell = quoted;
        i = j;
        cellStart = false;
        continue;
      }
      // Not a well-formed quoted cell (e.g. `"6" pipe`): read it literally.
    }
    cellStart = false;
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      cellStart = true;
      i += 1;
    } else if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      cellStart = true;
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch;
      i += 1;
    }
  }
  if (!cellStart || cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill('')] : r));
}

function quoteCell(cell: string): string {
  return /[\t\r\n"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

/** The inverse of `parseTsv`, for copying cells back to a spreadsheet. */
export function toTsv(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(quoteCell).join('\t')).join('\r\n');
}
