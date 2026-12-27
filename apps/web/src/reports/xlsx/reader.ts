// Reads the values of an `.xlsx` workbook (ADR-0125): sheet names in order, and each sheet as rows of plain values.
// Formulas give the value Excel saved with them. Formatting is ignored, except that a number shown as a date is
// marked, because Excel turns a typed `1-1/2` into one. Nothing is fetched; the zip is read by the kernel.
import { readZip } from '@oet/tonnage-core';

export type ReadCell = string | number | { date: number } | null;

export interface ReadSheet {
  name: string;
  /** Rows from row 1 of the sheet; missing cells are `null`. */
  rows: ReadCell[][];
}

export type ReadXlsxResult =
  { ok: true; sheets: ReadSheet[] } | { ok: false; reason: 'not-xlsx' | 'too-large' | 'damaged' };

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 500;

class Damaged extends Error {}

function xml(bytes: Uint8Array | undefined): Document | undefined {
  if (!bytes) return undefined;
  const text = new TextDecoder().decode(bytes);
  // Workbooks never carry a document type; one could only be there to expand into something large.
  if (text.includes('<!DOCTYPE')) throw new Damaged();
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Damaged();
  return doc;
}

const all = (node: Document | Element, name: string): Element[] =>
  Array.from(node.getElementsByTagNameNS('*', name));

/** The text of a string item without its phonetic hints. */
const itemText = (node: Element): string =>
  all(node, 't')
    .filter((x) => x.parentElement?.localName !== 'rPh')
    .map((x) => x.textContent ?? '')
    .join('');

/** `BC12` → column 54, row 11 (both from 0). */
function place(ref: string): { row: number; col: number } | undefined {
  const m = /^([A-Z]{1,3})(\d+)$/.exec(ref);
  if (!m) return undefined;
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + ch.charCodeAt(0) - 64;
  return { row: Number(m[2]) - 1, col: col - 1 };
}

/** Cell style index → whether it shows a date. */
function dateStyles(doc: Document | undefined): boolean[] {
  if (!doc) return [];
  const formats = new Map(
    all(doc, 'numFmt').map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode') ?? '']),
  );
  const isDate = (id: string | null): boolean => {
    const n = Number(id);
    if ((n >= 14 && n <= 22) || (n >= 27 && n <= 36) || (n >= 45 && n <= 47) || (n >= 50 && n <= 58))
      return true;
    const code = formats.get(id);
    return code !== undefined && /[dmyh]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''));
  };
  const xfs = all(doc, 'cellXfs')[0];
  return xfs ? all(xfs, 'xf').map((x) => isDate(x.getAttribute('numFmtId'))) : [];
}

function sheetRows(doc: Document, strings: readonly string[], dates: readonly boolean[]): ReadCell[][] {
  const rows: ReadCell[][] = [];
  let nextRow = 0;
  for (const r of all(doc, 'row')) {
    const at = Number(r.getAttribute('r'));
    const row = at > 0 ? at - 1 : nextRow;
    nextRow = row + 1;
    if (row >= MAX_ROWS) break;
    const cells: ReadCell[] = [];
    let nextCol = 0;
    for (const c of all(r, 'c')) {
      const col = place(c.getAttribute('r') ?? '')?.col ?? nextCol;
      nextCol = col + 1;
      if (col >= MAX_COLUMNS) continue;
      const type = c.getAttribute('t');
      const raw = all(c, 'v')[0]?.textContent ?? '';
      let v: ReadCell;
      if (type === 'inlineStr') v = itemText(c);
      else if (type === 's') v = strings[Number(raw)] ?? '';
      else if (type === 'str' || type === 'e' || type === 'd') v = raw;
      else if (raw === '') v = null;
      else {
        const n = Number(raw);
        v = !Number.isFinite(n) ? raw : dates[Number(c.getAttribute('s') ?? 0)] ? { date: n } : n;
      }
      while (cells.length < col) cells.push(null);
      cells[col] = v === '' ? null : v;
    }
    while (rows.length < row) rows.push([]);
    rows[row] = cells;
  }
  return rows;
}

/** Never throws. */
export function readXlsx(bytes: Uint8Array): ReadXlsxResult {
  const zip = readZip(bytes, MAX_BYTES);
  if (!zip.ok) return { ok: false, reason: zip.reason === 'too-large' ? 'too-large' : 'not-xlsx' };
  const { files } = zip;
  try {
    const book = xml(files['xl/workbook.xml']);
    const rels = xml(files['xl/_rels/workbook.xml.rels']);
    if (!book || !rels) return { ok: false, reason: 'not-xlsx' };
    const targets = new Map(
      all(rels, 'Relationship').map((r) => {
        const target = r.getAttribute('Target') ?? '';
        return [r.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : `xl/${target}`];
      }),
    );
    const strings = files['xl/sharedStrings.xml']
      ? all(xml(files['xl/sharedStrings.xml'])!, 'si').map(itemText)
      : [];
    const dates = dateStyles(xml(files['xl/styles.xml']));
    const sheets: ReadSheet[] = [];
    for (const s of all(book, 'sheet')) {
      const id = Array.from(s.attributes).find((a) => a.localName === 'id')?.value ?? null;
      const doc = xml(files[targets.get(id) ?? '']);
      // A chart sheet has no cells.
      if (doc && doc.documentElement.localName === 'worksheet')
        sheets.push({ name: s.getAttribute('name') ?? '', rows: sheetRows(doc, strings, dates) });
    }
    return { ok: true, sheets };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}
